// صدانویس — GPL-3.0-or-later. JNI bindings to tinyasr (libsadanevis_jni.so). Strings are UTF-8 byte[].
package ir.sadanevis.app;

import java.nio.charset.StandardCharsets;

final class Asr {
    static { System.loadLibrary("sadanevis_jni"); }
    private Asr() {}

    static native long load(byte[] asrPath, byte[] vadPath, byte[] paraPath);
    static native byte[] lastError();
    static native int pinBigCores();
    static native void setThreads(long models, int threads);
    static native void free(long models);
    static native long fileNew(long models, byte[] lang, int beam);
    static native byte[] push(long file, float[] pcm, int n);
    static native byte[] finish(long file);
    static native float position(long file);
    static native void fileFree(long file);

    static byte[] b(String s) { return s.getBytes(StandardCharsets.UTF_8); }
    static String s(byte[] b) { return b == null ? "" : new String(b, StandardCharsets.UTF_8); }
    static String error() { return s(lastError()); }
}
