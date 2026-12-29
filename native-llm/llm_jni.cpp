// صدانویس — GPL-3.0-or-later. JNI bridge: ir.sadanevis.app.Llm  <->  sn::Engine (llama.cpp).
#include <jni.h>
#include <android/log.h>
#include <mutex>
#include <string>
#include "llm_core.h"
#include "llm_params.h"

#define TAG "sadanevis-llm"

static std::mutex g_err_mu;
static std::string g_err;
static void set_err(const std::string & e) { std::lock_guard<std::mutex> l(g_err_mu); g_err = e; }

static std::string bytes_of(JNIEnv * env, jbyteArray a) {
    if (!a) return {};
    jsize n = env->GetArrayLength(a);
    std::string s((size_t) n, '\0');
    if (n) env->GetByteArrayRegion(a, 0, n, reinterpret_cast<jbyte *>(&s[0]));
    return s;
}
static jstring jstr(JNIEnv * env, const std::string & s) {
    // build through new String(byte[], UTF_8): NewStringUTF only takes *modified* UTF-8
    jbyteArray b = env->NewByteArray((jsize) s.size());
    env->SetByteArrayRegion(b, 0, (jsize) s.size(), reinterpret_cast<const jbyte *>(s.data()));
    jclass cls = env->FindClass("java/lang/String");
    jmethodID ctor = env->GetMethodID(cls, "<init>", "([BLjava/lang/String;)V");
    jstring enc = env->NewStringUTF("UTF-8");
    auto r = (jstring) env->NewObject(cls, ctor, b, enc);
    env->DeleteLocalRef(b); env->DeleteLocalRef(enc); env->DeleteLocalRef(cls);
    return r;
}

extern "C" {

JNIEXPORT jstring JNICALL Java_ir_sadanevis_app_Llm_nInit(JNIEnv * env, jclass, jstring libdir) {
    const char * d = libdir ? env->GetStringUTFChars(libdir, nullptr) : nullptr;
    std::string info = sn::Engine::backend_init(d);
    if (d) env->ReleaseStringUTFChars(libdir, d);
    __android_log_print(ANDROID_LOG_INFO, TAG, "system info: %s", info.c_str());
    return jstr(env, info);
}

JNIEXPORT jlong JNICALL Java_ir_sadanevis_app_Llm_nLoad(JNIEnv * env, jclass, jstring path, jint n_ctx, jint n_threads) {
    const char * p = env->GetStringUTFChars(path, nullptr);
    std::string sp(p);
    env->ReleaseStringUTFChars(path, p);
    auto * e = new sn::Engine();
    std::string err;
    if (!e->load(sp, n_ctx, n_threads, err)) { delete e; set_err(err); return 0; }
    return reinterpret_cast<jlong>(e);
}

JNIEXPORT jstring JNICALL Java_ir_sadanevis_app_Llm_nError(JNIEnv * env, jclass) {
    std::lock_guard<std::mutex> l(g_err_mu);
    return jstr(env, g_err);
}

JNIEXPORT jstring JNICALL Java_ir_sadanevis_app_Llm_nCheck(JNIEnv * env, jclass, jstring path) {
    const char * p = env->GetStringUTFChars(path, nullptr);
    std::string err;
    bool ok = sn::check_gguf(p, err);
    env->ReleaseStringUTFChars(path, p);
    return jstr(env, ok ? "" : err);
}

JNIEXPORT jstring JNICALL Java_ir_sadanevis_app_Llm_nDescribe(JNIEnv * env, jclass, jlong h) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    return jstr(env, e ? e->describe() + " · n_ctx " + std::to_string(e->n_ctx()) : "");
}

JNIEXPORT jstring JNICALL Java_ir_sadanevis_app_Llm_nTemplate(JNIEnv * env, jclass, jlong h) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    return jstr(env, e ? e->chat_template() : "");
}

/** messages: UTF-8 JSON [{role, content}] -> prompt formatted with the model's own chat template ("" if unsupported). */
JNIEXPORT jstring JNICALL Java_ir_sadanevis_app_Llm_nFormat(JNIEnv * env, jclass, jlong h, jbyteArray messages) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    if (!e) return jstr(env, "");
    auto j = nlohmann::json::parse(bytes_of(env, messages), nullptr, false);
    if (!j.is_array()) return jstr(env, "");
    std::vector<std::pair<std::string, std::string>> m;
    for (auto & x : j) if (x.is_object()) m.emplace_back(x.value("role", std::string("user")), x.value("content", std::string()));
    return jstr(env, e->apply_template(m));
}

JNIEXPORT jint JNICALL Java_ir_sadanevis_app_Llm_nCtx(JNIEnv *, jclass, jlong h) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    return e ? e->n_ctx() : 0;
}

/** sink: object with `boolean onToken(byte[] utf8)`. Returns the stats JSON. */
JNIEXPORT jstring JNICALL Java_ir_sadanevis_app_Llm_nGenerate(JNIEnv * env, jclass, jlong h, jbyteArray prompt,
                                                              jstring params, jobject sink) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    sn::GenStats st;
    if (!e) { st.stop = "error"; st.error = "no model"; return jstr(env, sn::stats_to_json(st, 0)); }
    std::string pr = bytes_of(env, prompt);
    const char * pj = params ? env->GetStringUTFChars(params, nullptr) : nullptr;
    sn::GenParams gp = sn::params_from_json(pj ? pj : "");
    if (pj) env->ReleaseStringUTFChars(params, pj);
    jclass cls = env->GetObjectClass(sink);
    jmethodID m = env->GetMethodID(cls, "onToken", "([B)Z");
    e->generate(pr, gp, [&](const char * s, size_t n) -> bool {
        jbyteArray b = env->NewByteArray((jsize) n);
        env->SetByteArrayRegion(b, 0, (jsize) n, reinterpret_cast<const jbyte *>(s));
        jboolean go = env->CallBooleanMethod(sink, m, b);
        env->DeleteLocalRef(b);
        if (env->ExceptionCheck()) { env->ExceptionClear(); return false; }
        return go == JNI_TRUE;
    }, st);
    env->DeleteLocalRef(cls);
    return jstr(env, sn::stats_to_json(st, e->n_ctx()));
}

JNIEXPORT void JNICALL Java_ir_sadanevis_app_Llm_nCancel(JNIEnv *, jclass, jlong h) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    if (e) e->cancel();
}

JNIEXPORT jint JNICALL Java_ir_sadanevis_app_Llm_nCount(JNIEnv * env, jclass, jlong h, jbyteArray text) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    std::string s = bytes_of(env, text);
    return e ? e->count_tokens(s) : (jint) (s.size() / 3);
}

JNIEXPORT void JNICALL Java_ir_sadanevis_app_Llm_nReset(JNIEnv *, jclass, jlong h) {
    auto * e = reinterpret_cast<sn::Engine *>(h);
    if (e) e->reset();
}

JNIEXPORT void JNICALL Java_ir_sadanevis_app_Llm_nFree(JNIEnv *, jclass, jlong h) {
    delete reinterpret_cast<sn::Engine *>(h);
}

}  // extern "C"
