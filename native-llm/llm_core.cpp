// صدانویس — GPL-3.0-or-later. See llm_core.h.
#define LLAMA_DEPRECATED_SILENCE 1
#include "llm_core.h"

#include "llama.h"
#include "ggml-backend.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <sys/stat.h>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"
#pragma GCC diagnostic ignored "-Wdeprecated-declarations"

namespace sn {

static double now_ms() {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}

static void quiet_log(enum ggml_log_level level, const char * text, void *) {
    if (level >= GGML_LOG_LEVEL_WARN) fputs(text, stderr);
}

std::string Engine::backend_init(const char * libdir) {
    static bool done = false;
    if (!done) {
        llama_log_set(quiet_log, nullptr);
        if (libdir && *libdir) ggml_backend_load_all_from_path(libdir);
        else ggml_backend_load_all();
        llama_backend_init();
        done = true;
    }
    return llama_print_system_info();
}

bool check_gguf(const std::string & path, std::string & err) {
    struct stat sb;
    if (stat(path.c_str(), &sb) != 0) { err = "missing"; return false; }
    if (sb.st_size < 1024 * 1024) { err = "too small"; return false; }
    FILE * f = fopen(path.c_str(), "rb");
    if (!f) { err = "unreadable"; return false; }
    char magic[4] = {0}; uint32_t ver = 0;
    size_t n = fread(magic, 1, 4, f); n += fread(&ver, 1, 4, f);
    fclose(f);
    if (n != 8 || memcmp(magic, "GGUF", 4) != 0) { err = "not a GGUF file"; return false; }
    if (ver < 2 || ver > 3) { err = "unsupported GGUF version"; return false; }
    return true;
}

bool Engine::abort_cb(void * data) { return static_cast<Engine *>(data)->cancel_.load(); }

Engine::~Engine() {
    if (ctx_) llama_free(ctx_);
    if (model_) llama_model_free(model_);
}

bool Engine::load(const std::string & path, int n_ctx, int n_threads, std::string & err) {
    if (!check_gguf(path, err)) return false;
    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;
    mp.load_mode = LLAMA_LOAD_MODE_MMAP;   // pages come from the file; no mlock
    // SN_NO_REPACK=1 (desktop tests on small-RAM hosts): keep weights in the mmapped file instead of repacked copies
    if (const char * e = getenv("SN_NO_REPACK")) if (*e == '1') mp.use_extra_bufts = false;
    model_ = llama_model_load_from_file(path.c_str(), mp);
    if (!model_) { err = "model load failed (corrupt or unsupported file)"; return false; }
    vocab_ = llama_model_get_vocab(model_);
    int train = llama_model_n_ctx_train(model_);
    if (train > 0 && n_ctx > train) n_ctx = train;
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = n_ctx;
    cp.n_batch = n_batch_;
    cp.n_ubatch = n_batch_;
    cp.n_seq_max = 1;
    cp.n_threads = n_threads;
    cp.n_threads_batch = n_threads;
    // Flash attention lets the KV cache be q8_0: half the memory of f16 at practically the same quality.
    cp.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_ENABLED;
    cp.type_k = GGML_TYPE_Q8_0;
    cp.type_v = GGML_TYPE_Q8_0;
    cp.no_perf = true;
    ctx_ = llama_init_from_model(model_, cp);
    if (!ctx_) {   // fall back to the plain f16 cache
        cp.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_AUTO;
        cp.type_k = GGML_TYPE_F16; cp.type_v = GGML_TYPE_F16;
        ctx_ = llama_init_from_model(model_, cp);
    }
    if (!ctx_) { err = "context init failed (not enough memory?)"; llama_model_free(model_); model_ = nullptr; return false; }
    llama_set_abort_callback(ctx_, abort_cb, this);
    return true;
}

int Engine::n_ctx() const { return ctx_ ? (int) llama_n_ctx(ctx_) : 0; }

std::string Engine::describe() const {
    if (!model_) return "";
    char buf[256];
    llama_model_desc(model_, buf, sizeof buf);
    return buf;
}

std::string Engine::chat_template() const {
    const char * t = model_ ? llama_model_chat_template(model_, nullptr) : nullptr;
    return t ? t : "";
}

std::string Engine::apply_template(const std::vector<std::pair<std::string, std::string>> & msgs) const {
    const char * tmpl = model_ ? llama_model_chat_template(model_, nullptr) : nullptr;
    if (!tmpl) return "";
    std::vector<llama_chat_message> m;
    for (auto & x : msgs) m.push_back({x.first.c_str(), x.second.c_str()});
    size_t total = 256; for (auto & x : msgs) total += x.second.size() * 2 + 64;
    std::vector<char> buf(total);
    int n = llama_chat_apply_template(tmpl, m.data(), m.size(), true, buf.data(), (int32_t) buf.size());
    if (n < 0) return "";
    if ((size_t) n > buf.size()) { buf.resize(n); n = llama_chat_apply_template(tmpl, m.data(), m.size(), true, buf.data(), (int32_t) buf.size()); }
    return n > 0 ? std::string(buf.data(), n) : "";
}

void Engine::reset() {
    if (ctx_) llama_memory_clear(llama_get_memory(ctx_), true);
    cache_.clear();
}

static std::vector<int32_t> tokenize(const llama_vocab * v, const std::string & s) {
    int n = -llama_tokenize(v, s.data(), (int32_t) s.size(), nullptr, 0, false, true);
    if (n <= 0) return {};
    std::vector<int32_t> t(n);
    int m = llama_tokenize(v, s.data(), (int32_t) s.size(), t.data(), n, false, true);
    if (m < 0) return {};
    t.resize(m);
    return t;
}

int Engine::count_tokens(const std::string & text) const {
    if (!vocab_) return (int) text.size() / 3;
    return (int) tokenize(vocab_, text).size();
}

bool Engine::decode_prompt(const std::vector<int32_t> & toks, size_t from, GenStats & st) {
    for (size_t i = from; i < toks.size(); i += n_batch_) {
        int n = (int) std::min<size_t>(n_batch_, toks.size() - i);
        llama_batch b = llama_batch_get_one(const_cast<int32_t *>(toks.data()) + i, n);
        int r = llama_decode(ctx_, b);
        if (r != 0) {
            st.stop = cancel_.load() ? "cancel" : "error";
            if (!cancel_.load()) st.error = "decode failed (" + std::to_string(r) + ")";
            // the cache content is unknown now: drop it
            llama_memory_clear(llama_get_memory(ctx_), true);
            cache_.clear();
            return false;
        }
        cache_.insert(cache_.end(), toks.begin() + i, toks.begin() + i + n);
    }
    return true;
}

// Length of the complete UTF-8 prefix of s (an incomplete trailing sequence is kept for later).
static size_t utf8_complete(const std::string & s) {
    size_t n = s.size(), i = n;
    int back = 0;
    while (i > 0 && back < 4) {
        unsigned char c = (unsigned char) s[i - 1];
        if ((c & 0xC0) == 0x80) { i--; back++; continue; }
        int need = (c & 0x80) == 0 ? 1 : (c & 0xE0) == 0xC0 ? 2 : (c & 0xF0) == 0xE0 ? 3 : (c & 0xF8) == 0xF0 ? 4 : 1;
        return (back + 1 >= need) ? n : i - 1;
    }
    return n;
}

int Engine::generate(const std::string & prompt, const GenParams & p, const TokenCb & cb, GenStats & st) {
    st = GenStats();
    cancel_.store(false);
    if (!ctx_) { st.stop = "error"; st.error = "no model"; return -1; }
    std::vector<int32_t> toks = tokenize(vocab_, prompt);
    if (toks.empty()) { st.stop = "error"; st.error = "empty prompt"; return -1; }
    const int nctx = (int) llama_n_ctx(ctx_);
    st.n_prompt = (int) toks.size();
    if ((int) toks.size() > nctx - 16) { st.stop = "error"; st.error = "prompt too long"; return -2; }
    int max_new = std::min(p.max_tokens, nctx - (int) toks.size() - 1);

    // ---- context reuse: keep the longest common prefix that is already in the KV cache ----
    size_t keep = 0;
    while (keep < cache_.size() && keep < toks.size() && cache_[keep] == toks[keep]) keep++;
    if (keep == toks.size()) keep--;          // re-evaluate the last token to get fresh logits
    auto * mem = llama_get_memory(ctx_);
    if (keep < cache_.size()) {
        if (!llama_memory_seq_rm(mem, 0, (llama_pos) keep, -1)) { llama_memory_clear(mem, true); keep = 0; }
        cache_.resize(keep);
    }
    st.n_reused = (int) keep;

    double t0 = now_ms();
    if (!decode_prompt(toks, keep, st)) { st.t_prompt_ms = now_ms() - t0; return -1; }
    st.t_prompt_ms = now_ms() - t0;

    // ---- sampler ----
    llama_sampler * chain = llama_sampler_chain_init(llama_sampler_chain_default_params());
    const int n_vocab = llama_vocab_n_tokens(vocab_);
    // top-k first (penalties scan the candidates, keep that list short), then penalties
    llama_sampler_chain_add(chain, llama_sampler_init_top_k(p.top_k > 0 ? p.top_k : 40));
    if (p.repeat != 1.0f || p.presence != 0.0f)
        llama_sampler_chain_add(chain, llama_sampler_init_penalties(n_vocab, p.repeat_last, p.repeat, 0.0f, p.presence));
    if (p.temp <= 0.0f) {
        llama_sampler_chain_add(chain, llama_sampler_init_greedy());
    } else {
        if (p.top_p < 1.0f) llama_sampler_chain_add(chain, llama_sampler_init_top_p(p.top_p, 1));
        if (p.min_p > 0.0f) llama_sampler_chain_add(chain, llama_sampler_init_min_p(p.min_p, 1));
        llama_sampler_chain_add(chain, llama_sampler_init_temp(p.temp));
        llama_sampler_chain_add(chain, llama_sampler_init_dist(p.seed));
    }
    llama_sampler * grammar = nullptr;
    if (!p.grammar.empty()) {
        grammar = llama_sampler_init_grammar(vocab_, p.grammar.c_str(), "root");
        if (!grammar) { llama_sampler_free(chain); st.stop = "error"; st.error = "bad grammar"; return -1; }
    }
    // penalties look at the recent history: seed them with the end of the prompt
    for (size_t i = toks.size() > 64 ? toks.size() - 64 : 0; i < toks.size(); i++) llama_sampler_accept(chain, toks[i]);

    std::vector<llama_token_data> cur(n_vocab);
    auto fill = [&](const float * logits) {
        for (int i = 0; i < n_vocab; i++) cur[i] = llama_token_data{i, logits[i], 0.0f};
        return llama_token_data_array{cur.data(), (size_t) n_vocab, -1, false};
    };

    std::string pending;
    double t1 = now_ms();
    st.stop = "length";
    for (int i = 0; i < max_new; i++) {
        if (cancel_.load()) { st.stop = "cancel"; break; }
        const float * logits = llama_get_logits_ith(ctx_, -1);
        llama_token_data_array arr = fill(logits);
        llama_sampler_apply(chain, &arr);
        llama_token id = arr.data[arr.selected].id;
        if (grammar) {
            // fast path: check only the chosen token against the grammar; resample with the grammar if it is rejected
            llama_token_data one{id, 1.0f, 0.0f};
            llama_token_data_array a1{&one, 1, -1, false};
            llama_sampler_apply(grammar, &a1);
            if (std::isinf(one.logit) && one.logit < 0) {
                arr = fill(logits);
                llama_sampler_apply(grammar, &arr);
                llama_sampler_apply(chain, &arr);
                id = arr.data[arr.selected].id;
            }
            llama_sampler_accept(grammar, id);
        }
        llama_sampler_accept(chain, id);
        if (llama_vocab_is_eog(vocab_, id)) { st.stop = "eos"; break; }
        st.n_gen++;
        char buf[256];
        int n = llama_token_to_piece(vocab_, id, buf, sizeof buf, 0, false);
        if (n > 0) pending.append(buf, n);
        size_t ok = utf8_complete(pending);
        if (ok > 0) {
            if (!cb(pending.data(), ok)) { st.stop = "cancel"; pending.clear(); }
            else pending.erase(0, ok);
        }
        if (st.stop == "cancel") break;
        if ((int) cache_.size() + 1 >= nctx) { st.stop = "ctx"; break; }
        llama_batch b = llama_batch_get_one(&id, 1);
        if (llama_decode(ctx_, b) != 0) {
            st.stop = cancel_.load() ? "cancel" : "error";
            if (st.stop == "error") st.error = "decode failed";
            llama_memory_clear(mem, true); cache_.clear();
            break;
        }
        cache_.push_back(id);
    }
    if (!pending.empty() && st.stop != "cancel") cb(pending.data(), pending.size());
    st.t_gen_ms = now_ms() - t1;
    if (grammar) llama_sampler_free(grammar);
    llama_sampler_free(chain);
    return st.stop == "error" ? -1 : 0;
}

}  // namespace sn
