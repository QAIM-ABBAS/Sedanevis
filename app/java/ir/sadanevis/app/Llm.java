// صدانویس — GPL-3.0-or-later. JNI over native-llm (llama.cpp). arm64-v8a only; everything degrades to "AI unavailable".
package ir.sadanevis.app;

final class Llm {
    interface Sink { boolean onToken(byte[] utf8); }

    static final boolean LOADED;
    static final String LOAD_ERROR;
    static {
        boolean ok = false; String err = null;
        try { System.loadLibrary("sadanevis_llm"); ok = true; }
        catch (Throwable t) { err = String.valueOf(t.getMessage()); }
        LOADED = ok; LOAD_ERROR = err;
    }

    static native String nInit(String nativeLibDir);
    static native long nLoad(String path, int nCtx, int nThreads);
    static native String nError();
    static native String nCheck(String path);
    static native String nDescribe(long h);
    static native String nTemplate(long h);
    static native String nFormat(long h, byte[] messagesJson);
    static native int nCtx(long h);
    static native String nGenerate(long h, byte[] prompt, String paramsJson, Sink sink);
    static native void nCancel(long h);
    static native int nCount(long h, byte[] text);
    static native void nReset(long h);
    static native void nFree(long h);

    private Llm() {}
}
