// صدانویس — GPL-3.0-or-later. On-device AI: model catalog, resumable download (mirror, pause/resume, retry,
// free-space check, SHA-256), .gguf import, load/unload (RAM checks, idle unload), streaming generation.
// Everything runs on background threads; the page gets JSON events (aiState / aiDl / aiTok / aiDone).
package ir.sadanevis.app;

import android.app.ActivityManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.StatFs;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

final class LlmManager {
    interface Emitter { void emit(String json); }

    /** Catalog. Sizes and SHA-256 are the Hugging Face LFS values (verified 2026-12-29). */
    static final class Model {
        final String id, name, sub, repo, file, sha256; final long size; final double minRamGb; final boolean think; final String speed;
        Model(String id, String name, String sub, String repo, String file, long size, String sha, double minRamGb, boolean think, String speed) {
            this.id = id; this.name = name; this.sub = sub; this.repo = repo; this.file = file; this.size = size; this.sha256 = sha;
            this.minRamGb = minRamGb; this.think = think; this.speed = speed;
        }
    }
    static final Model[] MODELS = {
        new Model("qwen3-1.7b", "سبک", "Qwen3‑1.7B · Q4_K_M", "unsloth/Qwen3-1.7B-GGUF", "Qwen3-1.7B-Q4_K_M.gguf",
                1107409472L, "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897", 4, true, "fast"),
        new Model("qwen3-4b-2507", "دقیق", "Qwen3‑4B‑Instruct‑2507 · Q4_K_M", "unsloth/Qwen3-4B-Instruct-2507-GGUF", "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
                2497281120L, "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597", 8, false, "medium"),
    };
    static final String CUSTOM = "custom";
    static final String DEFAULT_MIRROR = "https://huggingface.co";

    private static LlmManager inst;
    static synchronized LlmManager get(Context c) { if (inst == null) inst = new LlmManager(c.getApplicationContext()); return inst; }

    private final Context app;
    private final SharedPreferences prefs;
    private final ExecutorService gen = Executors.newSingleThreadExecutor();   // load + generate: one at a time
    private final Handler main = new Handler(Looper.getMainLooper());
    volatile Emitter emitter;

    private long handle;                 // used only on `gen`
    private String loadedId, loadedTemplate = "chatml";
    private int loadedCtx;
    private volatile boolean generating, loading;
    private volatile long genHandle;     // for cancel from the UI thread
    private volatile boolean cancelReq;
    private String sysInfo = "";
    private boolean inited;

    // download state
    private volatile String dlId;        // model being downloaded
    private volatile boolean dlPause, dlCancel;
    private volatile long dlGot, dlTotal, dlSpeed;
    private volatile String dlState = "idle", dlError;
    private Thread dlThread;

    private LlmManager(Context c) { app = c; prefs = c.getSharedPreferences("ai", Context.MODE_PRIVATE); }

    // ---------------- device / support ----------------
    static boolean abiSupported() {
        for (String a : Build.SUPPORTED_64_BIT_ABIS) if ("arm64-v8a".equals(a)) return true;
        return false;
    }
    boolean supported() { return abiSupported() && Llm.LOADED; }
    long totalRam() { ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo(); ((ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(mi); return mi.totalMem; }
    long availRam() { ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo(); ((ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(mi); return mi.availMem; }
    private File dir() { File d = new File(app.getFilesDir(), "llm"); d.mkdirs(); return d; }
    private File fileOf(String id) {
        if (CUSTOM.equals(id)) return new File(dir(), "custom.gguf");
        Model m = model(id); return m == null ? null : new File(dir(), m.file);
    }
    static Model model(String id) { for (Model m : MODELS) if (m.id.equals(id)) return m; return null; }
    boolean installed(String id) { File f = fileOf(id); return f != null && f.exists() && f.length() > (1 << 20); }
    String active() {
        String a = prefs.getString("active", null);
        if (a != null && installed(a)) return a;
        for (Model m : MODELS) if (installed(m.id)) return m.id;
        return installed(CUSTOM) ? CUSTOM : null;
    }
    String mirror() { return prefs.getString("mirror", DEFAULT_MIRROR); }

    JSONObject state() {
        JSONObject o = new JSONObject();
        try {
            o.put("supported", supported());
            o.put("abiOk", abiSupported());
            if (!Llm.LOADED) o.put("libError", Llm.LOAD_ERROR);
            o.put("ramTotal", totalRam()); o.put("ramAvail", availRam());
            o.put("free", new StatFs(dir().getPath()).getAvailableBytes());
            o.put("active", active() == null ? JSONObject.NULL : active());
            o.put("loaded", loadedId == null ? JSONObject.NULL : loadedId);
            o.put("loading", loading); o.put("generating", generating);
            o.put("nCtx", loadedCtx > 0 ? loadedCtx : defaultCtx());
            o.put("template", loadedTemplate);
            o.put("mirror", mirror());
            o.put("autoTitle", prefs.getBoolean("autoTitle", false));
            o.put("idleMin", prefs.getInt("idleMin", 5));
            o.put("sys", sysInfo);
            JSONArray ms = new JSONArray();
            for (Model m : MODELS) {
                JSONObject x = new JSONObject();
                x.put("id", m.id); x.put("name", m.name); x.put("sub", m.sub); x.put("size", m.size); x.put("minRam", m.minRamGb);
                x.put("speed", m.speed); x.put("think", m.think); x.put("repo", m.repo); x.put("file", m.file);
                x.put("url", url(m)); x.put("sha256", m.sha256);
                x.put("installed", installed(m.id));
                File part = new File(dir(), m.file + ".part");
                x.put("partial", part.exists() ? part.length() : 0);
                ms.put(x);
            }
            if (installed(CUSTOM)) {
                JSONObject x = new JSONObject();
                x.put("id", CUSTOM); x.put("name", "مدل واردشده"); x.put("sub", prefs.getString("customName", "custom.gguf"));
                x.put("size", fileOf(CUSTOM).length()); x.put("installed", true); x.put("custom", true);
                x.put("think", customThink());
                ms.put(x);
            }
            o.put("models", ms);
            o.put("dl", dlJson());
        } catch (Exception ignored) {}
        return o;
    }
    private boolean customThink() {
        String n = prefs.getString("customName", "").toLowerCase(Locale.ROOT);
        return n.contains("qwen3") && !n.contains("2507") && !n.contains("instruct");
    }
    private JSONObject dlJson() {
        JSONObject d = new JSONObject();
        try {
            d.put("id", dlId == null ? JSONObject.NULL : dlId); d.put("state", dlState); d.put("got", dlGot); d.put("total", dlTotal);
            d.put("speed", dlSpeed); if (dlError != null) d.put("error", dlError);
        } catch (Exception ignored) {}
        return d;
    }
    private void emit(String type, JSONObject o) {
        try { o.put("type", type); } catch (Exception ignored) {}
        Emitter e = emitter; if (e != null) e.emit(o.toString());
    }
    void emitState() { emit("aiState", state()); }

    void setPref(String k, String v) {
        SharedPreferences.Editor e = prefs.edit();
        switch (k) {
            case "mirror": e.putString("mirror", v == null || v.trim().isEmpty() ? DEFAULT_MIRROR : v.trim().replaceAll("/+$", "")); break;
            case "autoTitle": e.putBoolean("autoTitle", "1".equals(v) || "true".equals(v)); break;
            case "idleMin": try { e.putInt("idleMin", Integer.parseInt(v)); } catch (Exception ignored) {} break;
            case "active": e.putString("active", v); break;
            default: return;
        }
        e.apply();
        if ("active".equals(k)) gen.execute(this::unloadNow);
        emitState();
    }

    // ---------------- download ----------------
    String url(Model m) {
        String base = mirror();
        if (base.toLowerCase(Locale.ROOT).endsWith(".gguf")) {
            // a full custom URL is only used for the model whose file name it ends with
            if (base.endsWith("/" + m.file)) return base;
            base = DEFAULT_MIRROR;
        }
        return base + "/" + m.repo + "/resolve/main/" + m.file + "?download=true";
    }

    synchronized void download(String id) {
        final Model m = model(id);
        if (m == null) return;
        if (dlThread != null && dlThread.isAlive()) {
            if (id.equals(dlId)) return;
            emit("toast", put(new JSONObject(), "text", "یک دانلود دیگر در جریان است"));
            return;
        }
        dlId = id; dlPause = false; dlCancel = false; dlError = null; dlState = "starting"; dlTotal = m.size;
        dlThread = new Thread(() -> runDownload(m), "llm-download");
        dlThread.start();
        emitState();
    }
    void pause() { dlPause = true; }
    boolean downloading() { String s = dlState; return "starting".equals(s) || "downloading".equals(s) || "retry".equals(s) || "verifying".equals(s); }
    void cancelDownload(String id) {
        if (dlThread != null && dlThread.isAlive() && id.equals(dlId)) { dlCancel = true; return; }
        Model m = model(id); if (m != null) new File(dir(), m.file + ".part").delete();
        emitState();
    }

    private void runDownload(Model m) {
        File part = new File(dir(), m.file + ".part"), dst = new File(dir(), m.file);
        PowerManager.WakeLock wl = null; WifiManager.WifiLock wf = null;
        try {
            wl = ((PowerManager) app.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sadanevis:llm-dl");
            wl.acquire(6 * 3600 * 1000L);
            WifiManager wm = (WifiManager) app.getSystemService(Context.WIFI_SERVICE);
            if (wm != null) { wf = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "sadanevis:llm-dl"); wf.acquire(); }
        } catch (Throwable ignored) {}
        int fails = 0;
        try {
            while (true) {
                long have = part.exists() ? part.length() : 0;
                dlGot = have;
                if (have >= m.size) break;
                long need = m.size - have + (64L << 20);
                long free = new StatFs(dir().getPath()).getAvailableBytes();
                if (free < need) { fail("space", "فضای خالی کافی نیست: " + RecordService.fa(String.format(Locale.US, "%.1f", need / 1e9)) + " گیگابایت لازم است"); return; }
                dlState = "downloading"; emitDl();
                try {
                    downloadOnce(m, part, have);
                    fails = 0;
                } catch (java.io.InterruptedIOException | InterruptedException e) {
                    // paused / cancelled
                } catch (Exception e) {
                    if (dlPause || dlCancel) { /* handled below */ }
                    else if (++fails > 6) { fail("net", "ارتباط برقرار نشد. اینترنت یا نشانی آینه را بررسی کنید و «ادامه» را بزنید. (" + e.getMessage() + ")"); return; }
                    else {
                        dlState = "retry"; dlError = "تلاش دوباره (" + RecordService.fa(String.valueOf(fails)) + ")…"; emitDl();
                        try { Thread.sleep(Math.min(30000, 2000L << fails)); } catch (InterruptedException ignored) {}
                        dlError = null;
                    }
                }
                if (dlCancel) { part.delete(); dlState = "idle"; dlId = null; dlGot = 0; emitState(); return; }
                if (dlPause) { dlState = "paused"; emitState(); return; }
            }
            // verify
            dlState = "verifying"; emitDl();
            String sha;
            try { sha = sha256(part); } catch (Exception e) { fail("io", "خواندن فایل دانلودشده ممکن نشد"); return; }
            if (!m.sha256.equalsIgnoreCase(sha)) {
                part.delete();
                fail("checksum", "فایل دانلودشده سالم نبود (checksum)؛ دوباره دانلود کنید.");
                return;
            }
            String bad = Llm.LOADED ? Llm.nCheck(part.getPath()) : "";
            if (bad != null && !bad.isEmpty()) { part.delete(); fail("bad", "فایل مدل معتبر نیست: " + bad); return; }
            dst.delete();
            if (!part.renameTo(dst)) { fail("io", "ذخیرهٔ فایل ممکن نشد"); return; }
            if (prefs.getString("active", null) == null || !installed(prefs.getString("active", null))) prefs.edit().putString("active", m.id).apply();
            dlState = "done"; dlId = null;
            emit("aiDl", put(dlJson(), "done", m.id));
            emitState();
        } finally {
            try { if (wl != null && wl.isHeld()) wl.release(); } catch (Throwable ignored) {}
            try { if (wf != null && wf.isHeld()) wf.release(); } catch (Throwable ignored) {}
        }
    }
    private void fail(String code, String msg) { dlState = "error"; dlError = msg; emit("aiDl", put(dlJson(), "code", code)); emitState(); }
    private long lastEmit;
    private void emitDl() { lastEmit = System.currentTimeMillis(); emit("aiDl", dlJson()); }

    private void downloadOnce(Model m, File part, long have) throws Exception {
        String u = url(m);
        HttpURLConnection c = null;
        for (int hop = 0; hop < 8; hop++) {   // follow redirects ourselves (huggingface → CDN, http ↔ https)
            c = (HttpURLConnection) new URL(u).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000); c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "Sadanevis/3.0 (Android)");
            c.setRequestProperty("Accept-Encoding", "identity");
            if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                u = new URL(new URL(u), c.getHeaderField("Location")).toString(); c.disconnect(); continue;
            }
            break;
        }
        int code = c.getResponseCode();
        if (code == 416) { c.disconnect(); return; }   // already complete
        if (code != 200 && code != 206) { c.disconnect(); throw new java.io.IOException("HTTP " + code); }
        boolean append = code == 206 && have > 0;
        if (!append) have = 0;
        try (InputStream is = c.getInputStream(); RandomAccessFile out = new RandomAccessFile(part, "rw")) {
            out.setLength(have); out.seek(have);
            byte[] buf = new byte[1 << 18];
            long t0 = System.currentTimeMillis(), b0 = have; int n;
            while ((n = is.read(buf)) > 0) {
                if (dlPause || dlCancel) throw new InterruptedException();
                out.write(buf, 0, n); have += n; dlGot = have;
                long now = System.currentTimeMillis();
                if (now - lastEmit > 400) {
                    if (now - t0 > 1500) { dlSpeed = (have - b0) * 1000 / (now - t0); t0 = now; b0 = have; }
                    emitDl();
                }
                if (have >= m.size) break;
            }
        } finally { c.disconnect(); }
        if (have < m.size) throw new java.io.IOException("connection closed");
    }

    static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream is = new FileInputStream(f)) { byte[] b = new byte[1 << 20]; int n; while ((n = is.read(b)) > 0) md.update(b, 0, n); }
        StringBuilder s = new StringBuilder(); for (byte x : md.digest()) s.append(String.format("%02x", x)); return s.toString();
    }

    /** Copy a user-picked .gguf into app storage, check it, make it the custom model. */
    void importModel(Uri uri, String name) {
        new Thread(() -> {
            File part = new File(dir(), "custom.gguf.part"), dst = fileOf(CUSTOM);
            try (InputStream is = app.getContentResolver().openInputStream(uri)) {
                if (is == null) throw new java.io.IOException("open");
                byte[] head = new byte[4]; int h = 0; while (h < 4) { int r = is.read(head, h, 4 - h); if (r <= 0) break; h += r; }
                if (h < 4 || head[0] != 'G' || head[1] != 'G' || head[2] != 'U' || head[3] != 'F') throw new IllegalArgumentException("این فایل GGUF نیست");
                long free = new StatFs(dir().getPath()).getAvailableBytes();
                dlId = CUSTOM; dlState = "importing"; dlGot = 0; dlTotal = 0; dlError = null;
                try (OutputStream os = new FileOutputStream(part)) {
                    os.write(head); long got = 4; byte[] b = new byte[1 << 18]; int n;
                    while ((n = is.read(b)) > 0) {
                        os.write(b, 0, n); got += n; dlGot = got;
                        if (got + (64L << 20) > free) throw new java.io.IOException("فضای خالی کافی نیست");
                        if (System.currentTimeMillis() - lastEmit > 400) emitDl();
                    }
                }
                String bad = Llm.LOADED ? Llm.nCheck(part.getPath()) : "";
                if (bad != null && !bad.isEmpty()) throw new IllegalArgumentException("فایل مدل معتبر نیست: " + bad);
                gen.execute(this::unloadNow);
                dst.delete();
                if (!part.renameTo(dst)) throw new java.io.IOException("rename");
                prefs.edit().putString("customName", name == null ? "model.gguf" : name).putString("active", CUSTOM).apply();
                dlState = "done"; dlId = null;
                emit("aiDl", put(dlJson(), "done", CUSTOM));
            } catch (Throwable e) {
                part.delete();
                dlState = "error"; dlId = null; dlError = "وارد کردن مدل ممکن نشد: " + e.getMessage();
                emit("aiDl", dlJson());
            }
            emitState();
        }, "llm-import").start();
    }

    void delete(String id) {
        gen.execute(() -> {
            if (id.equals(loadedId)) unloadNow();
            File f = fileOf(id); if (f != null) f.delete();
            Model m = model(id); if (m != null) new File(dir(), m.file + ".part").delete();
            if (id.equals(prefs.getString("active", null))) prefs.edit().remove("active").apply();
            emitState();
        });
    }

    // ---------------- load / unload ----------------
    int defaultCtx() { return totalRam() >= 7L * 1024 * 1024 * 1024 ? 8192 : 4096; }
    private double minRam(String id) { Model m = model(id); return m == null ? 4 : m.minRamGb; }

    /** On `gen`. Returns an error message (Persian) or null. */
    private String ensureLoaded() {
        String id = active();
        if (!supported()) return Llm.LOADED ? "این گوشی (پردازندهٔ ۳۲ بیتی/x86) از هوش مصنوعی پشتیبانی نمی‌کند." : "کتابخانهٔ هوش مصنوعی روی این گوشی بارگذاری نشد.";
        if (id == null) return "هنوز مدلی نصب نشده است. از «تنظیمات هوش مصنوعی» یک مدل دانلود کنید.";
        if (handle != 0 && id.equals(loadedId)) return null;
        unloadNow();
        File f = fileOf(id);
        if (f == null || !f.exists()) return "فایل مدل پیدا نشد؛ دوباره دانلود کنید.";
        double totalGb = totalRam() / 1073741824.0;
        if (totalGb + 0.3 < minRam(id) * 0.75) return "حافظهٔ رم این گوشی برای این مدل کم است (" + RecordService.fa(String.format(Locale.US, "%.0f", minRam(id))) + " گیگابایت پیشنهاد می‌شود). مدل «سبک» را امتحان کنید.";
        long need = f.length() + (400L << 20);
        if (availRam() < need * 0.6) emit("toast", put(new JSONObject(), "text", "رم آزاد کم است؛ برنامه‌های دیگر را ببندید تا هوش مصنوعی روان‌تر کار کند."));
        if (!inited) { sysInfo = Llm.nInit(app.getApplicationInfo().nativeLibraryDir); inited = true; }
        loading = true; emitState();
        int cores = Runtime.getRuntime().availableProcessors();
        int threads = Math.max(2, Math.min(4, cores - 2));   // the big/mid cores; leave the little ones for the UI
        long h = Llm.nLoad(f.getPath(), defaultCtx(), threads);
        loading = false;
        if (h == 0) {
            String e = Llm.nError();
            emitState();
            return "بارگذاری مدل ممکن نشد" + (e != null && !e.isEmpty() ? " (" + e + ")" : "") + ". اگر فایل خراب است، آن را حذف و دوباره دانلود کنید.";
        }
        synchronized (hl) { handle = h; } loadedId = id; loadedCtx = Llm.nCtx(h);
        String t = Llm.nTemplate(h);
        loadedTemplate = t == null || t.isEmpty() || t.contains("<|im_start|>") ? "chatml" : "model";
        emitState();
        return null;
    }
    private final Object hl = new Object();   // guards freeing the handle against count()/format() from the UI thread
    private void unloadNow() {
        synchronized (hl) { if (handle != 0) { long h = handle; handle = 0; genHandle = 0; Llm.nFree(h); } }
        loadedId = null; loadedCtx = 0;
    }
    private final Runnable idleUnload = () -> gen.execute(() -> { if (!generating && handle != 0) { unloadNow(); emitState(); } });
    void scheduleUnload(long ms) { main.removeCallbacks(idleUnload); if (ms >= 0) main.postDelayed(idleUnload, ms); }
    void onBackground() { if (!generating) scheduleUnload(30_000); }
    void onForeground() { scheduleUnload(-1); if (handle != 0) scheduleUnload(prefs.getInt("idleMin", 5) * 60_000L); }
    void onLowMemory() { if (!generating) gen.execute(() -> { unloadNow(); emitState(); }); }

    // ---------------- generation ----------------
    boolean thinkModel() { String id = loadedId != null ? loadedId : active(); if (id == null) return true; Model m = model(id); return m != null ? m.think : customThink(); }

    void generate(final String reqId, final String prompt, final String params) {
        cancelReq = false;
        scheduleUnload(-1);
        gen.execute(() -> {
            JSONObject done = new JSONObject();
            put(done, "id", reqId);
            try {
                if (cancelReq) { put(done, "stats", new JSONObject().put("stop", "cancel")); emit("aiDone", done); return; }
                String err = ensureLoaded();
                if (err != null) { put(done, "error", err); emit("aiDone", done); return; }
                generating = true; genHandle = handle;
                final StringBuilder buf = new StringBuilder();
                final long[] last = {0};
                String stats = Llm.nGenerate(handle, prompt.getBytes(StandardCharsets.UTF_8), params, bytes -> {
                    synchronized (buf) { buf.append(new String(bytes, StandardCharsets.UTF_8)); }
                    long now = System.currentTimeMillis();
                    if (now - last[0] > 60) { last[0] = now; flushTok(reqId, buf); }
                    return !cancelReq;
                });
                flushTok(reqId, buf);
                JSONObject st = new JSONObject(stats);
                if (cancelReq && !"cancel".equals(st.optString("stop"))) st.put("stop", "cancel");
                put(done, "stats", st);
                if (!st.optString("error").isEmpty() && "error".equals(st.optString("stop"))) put(done, "error", "خطای مدل: " + st.optString("error"));
                emit("aiDone", done);
            } catch (Throwable t) {
                put(done, "error", "خطا در هوش مصنوعی: " + t.getMessage());
                emit("aiDone", done);
            } finally {
                generating = false; genHandle = 0;
                scheduleUnload(prefs.getInt("idleMin", 5) * 60_000L);
            }
        });
    }
    private void flushTok(String reqId, StringBuilder buf) {
        String s;
        synchronized (buf) { if (buf.length() == 0) return; s = buf.toString(); buf.setLength(0); }
        JSONObject o = new JSONObject(); put(o, "id", reqId); put(o, "t", s);
        emit("aiTok", o);
    }
    void cancel() { cancelReq = true; long h = genHandle; if (h != 0) Llm.nCancel(h); }

    /** Exact token count when the model is loaded (thread-safe: the vocabulary is read-only), else -1. */
    int count(String text) { synchronized (hl) { return handle != 0 ? Llm.nCount(handle, text.getBytes(StandardCharsets.UTF_8)) : -1; } }
    String format(String messagesJson) { synchronized (hl) { return handle != 0 ? Llm.nFormat(handle, messagesJson.getBytes(StandardCharsets.UTF_8)) : ""; } }

    private static JSONObject put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (Exception ignored) {} return o; }
}
