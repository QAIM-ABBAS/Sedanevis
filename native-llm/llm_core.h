// صدانویس — GPL-3.0-or-later. Small on-device LLM engine over llama.cpp (shared by the JNI bridge and the host test CLI).
#pragma once
#include <atomic>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

struct llama_model;
struct llama_context;
struct llama_vocab;

namespace sn {

struct GenParams {
    int   max_tokens = 512;
    float temp       = 0.7f;
    float top_p      = 0.8f;
    int   top_k      = 20;
    float min_p      = 0.0f;
    float repeat     = 1.05f;   // repetition penalty (1 = off)
    float presence   = 0.0f;    // presence penalty
    int   repeat_last = 128;
    uint32_t seed    = 0xFFFFFFFF;
    std::string grammar;        // optional GBNF (root rule "root"): constrains the output, e.g. strict JSON
};

struct GenStats {
    int n_prompt = 0;       // prompt tokens
    int n_reused = 0;       // of which were already in the KV cache (context reuse)
    int n_gen = 0;          // generated tokens
    double t_prompt_ms = 0, t_gen_ms = 0;
    std::string stop;       // "eos" | "length" | "ctx" | "cancel" | "error"
    std::string error;
};

// Return false from the callback to stop. Bytes are always complete UTF-8 sequences.
using TokenCb = std::function<bool(const char *, size_t)>;

class Engine {
public:
    // Call once per process. libdir: where libggml-cpu-*.so live (Android: nativeLibraryDir); nullptr = statically linked.
    static std::string backend_init(const char * libdir);

    ~Engine();
    bool load(const std::string & path, int n_ctx, int n_threads, std::string & err);
    int  generate(const std::string & prompt, const GenParams & p, const TokenCb & cb, GenStats & st);
    int  count_tokens(const std::string & text) const;
    void cancel() { cancel_.store(true); }
    void reset();                    // forget the cached prompt
    int  n_ctx() const;
    std::string describe() const;    // model description for the UI
    std::string chat_template() const;   // the GGUF's tokenizer.chat_template ("" if none)
    // Formats [{role, content}] with the model's own template (llama_chat_apply_template); "" if unsupported.
    std::string apply_template(const std::vector<std::pair<std::string, std::string>> & msgs) const;

private:
    bool decode_prompt(const std::vector<int32_t> & toks, size_t from, GenStats & st);
    llama_model   * model_ = nullptr;
    llama_context * ctx_   = nullptr;
    const llama_vocab * vocab_ = nullptr;
    std::vector<int32_t> cache_;     // tokens currently in KV sequence 0
    std::atomic<bool> cancel_{false};
    int n_batch_ = 512;
    static bool abort_cb(void * data);
};

// Validates the GGUF header without loading (missing / truncated / not a GGUF file).
bool check_gguf(const std::string & path, std::string & err);

}  // namespace sn
