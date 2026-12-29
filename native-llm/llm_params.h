// صدانویس — GPL-3.0-or-later. GenParams <-> JSON (shared by the JNI bridge and the host CLI).
#pragma once
#include "llm_core.h"
#include <nlohmann/json.hpp>

namespace sn {

inline GenParams params_from_json(const std::string & s) {
    GenParams p;
    if (s.empty()) return p;
    auto j = nlohmann::json::parse(s, nullptr, false);
    if (j.is_discarded() || !j.is_object()) return p;
    p.max_tokens  = j.value("max_tokens", p.max_tokens);
    p.temp        = j.value("temp", p.temp);
    p.top_p       = j.value("top_p", p.top_p);
    p.top_k       = j.value("top_k", p.top_k);
    p.min_p       = j.value("min_p", p.min_p);
    p.repeat      = j.value("repeat", p.repeat);
    p.presence    = j.value("presence", p.presence);
    p.repeat_last = j.value("repeat_last", p.repeat_last);
    if (j.contains("seed") && j["seed"].is_number()) p.seed = j["seed"].get<uint32_t>();
    p.grammar     = j.value("grammar", std::string());
    return p;
}

inline std::string stats_to_json(const GenStats & st, int n_ctx) {
    nlohmann::json j;
    j["n_prompt"] = st.n_prompt; j["n_reused"] = st.n_reused; j["n_gen"] = st.n_gen;
    j["t_prompt_ms"] = st.t_prompt_ms; j["t_gen_ms"] = st.t_gen_ms;
    j["pp_tps"] = st.t_prompt_ms > 0 ? (st.n_prompt - st.n_reused) * 1000.0 / st.t_prompt_ms : 0.0;
    j["tg_tps"] = st.t_gen_ms > 0 ? st.n_gen * 1000.0 / st.t_gen_ms : 0.0;
    j["stop"] = st.stop; j["error"] = st.error; j["n_ctx"] = n_ctx;
    return j.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace);
}

}  // namespace sn
