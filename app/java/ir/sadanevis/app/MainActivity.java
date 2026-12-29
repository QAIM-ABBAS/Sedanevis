// صدانویس — GPL-3.0-or-later. Offline speech-to-text with tinyasr; language packs are downloaded in the app.
// WebView UI (assets/web) + native Java: decoding, JNI, intents, SQLite, recording service, audio player, export.
package ir.sadanevis.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Parcelable;
import android.print.PdfPrint;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final int REQ_PICK = 1, REQ_SAVE = 2, REQ_PERM_REC = 3, REQ_IMPORT_MODEL = 4;
    private static final String MODEL_VERSION = "aux-tinyasr-v10-1";   // the bundled VAD + paragraph models
    private static final ExecutorService EXEC = Executors.newSingleThreadExecutor();   // ASR: one job at a time
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();     // exports, purge
    private static long models;          // loaded once per process, used only on EXEC
    private static String loadedPack;    // the language pack `models` was loaded from (EXEC only)
    private static boolean pinned;
    private static int bigCores;

    private WebView web;
    private boolean pageReady;
    private final List<Uri> pendingUris = new ArrayList<>();
    private static volatile boolean cancel, busy;   // static: a transcription outlives a recreated activity
    private static volatile MainActivity current;   // the live activity receives events
    private final Handler ui = new Handler(Looper.getMainLooper());

    /** A transcription job: an imported Uri or an in-app recording file. */
    private static final class Job {
        Uri uri; File file; String name; String kind; double seconds; boolean imported;
    }
    private static final ArrayDeque<Job> queue = new ArrayDeque<>();

    // export state
    private File exportFile;
    private String exportMime;
    private WebView pdfView;             // kept alive while it prints

    // player
    private final Object pl = new Object();
    private MediaPlayer player;
    private long playerItem = -1;
    private float speed = 1f;

    private final RecordService.Listener recListener = new RecordService.Listener() {
        @Override public void onRecordingFinished(File f, double secs) { ui.post(() -> enqueueRecording(f, secs)); }
        @Override public void onRecordingError(String msg) { emit(put(ev("recError"), "text", msg)); }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        boolean dark = isSystemDark();
        setBars(dark);
        web = new WebView(this);
        web.setBackgroundColor(dark ? 0xFF121A22 : 0xFFF7F6F3);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("file".equals(u.getScheme())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("file:///android_asset/web/index.html");
        current = this;
        RecordService.listener = recListener;
        LlmManager.get(this).emitter = json -> {
            emit(json);
            // keep the screen on only while a model download is running
            if (json.contains("\"aiState\"") && !LlmManager.get(this).downloading()) {
                final MainActivity a = current != null ? current : this;
                a.runOnUiThread(() -> { if (!busy) a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
            }
        };
        AsrManager.get(this).emitter = json -> {
            emit(json);
            if (json.contains("\"asrState\"") && !AsrManager.get(this).downloading() && !LlmManager.get(this).downloading()) {
                final MainActivity a = current != null ? current : this;
                a.runOnUiThread(() -> { if (!busy) a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
            }
        };
        PurgeJob.schedule(this);
        IO.execute(() -> { try { Db.get(this).purge(); } catch (Exception ignored) {} cleanExports(); });
        handleIntent(getIntent());
    }

    @Override protected void onDestroy() {
        if (RecordService.listener == recListener) RecordService.listener = null;
        if (current == this) current = null;
        synchronized (pl) { if (player != null) { player.release(); player = null; playerItem = -1; } }
        super.onDestroy();
    }

    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); handleIntent(intent); }

    @Override protected void onResume() {
        super.onResume();
        if (pageReady) emit(ev("resume"));
    }

    // on-device AI: free the model's RAM when the app is in the background or the system is short of memory
    @Override protected void onStart() { super.onStart(); LlmManager.get(this).onForeground(); }
    @Override protected void onStop() { super.onStop(); LlmManager.get(this).onBackground(); }
    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW && level != TRIM_MEMORY_UI_HIDDEN) LlmManager.get(this).onLowMemory();
    }

    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(window.sn&&window.sn.back)?window.sn.back():false", v -> {
            if (!"true".equals(v)) MainActivity.super.onBackPressed();
        });
    }

    private boolean isSystemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    private void setBars(boolean dark) {
        Window w = getWindow();
        int bg = dark ? 0xFF121A22 : 0xFFF7F6F3;
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(bg);
        w.setNavigationBarColor(dark ? 0xFF16212B : 0xFFFFFFFF);
        int f = w.getDecorView().getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= 23) f = dark ? f & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : f | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= 26) f = dark ? f & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : f | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        w.getDecorView().setSystemUiVisibility(f);
        if (web != null) web.setBackgroundColor(bg);
    }

    private void handleIntent(Intent in) {
        if (in == null) return;
        List<Uri> us = new ArrayList<>();
        String a = in.getAction();
        if (Intent.ACTION_SEND.equals(a)) {
            Parcelable p = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (p instanceof Uri) us.add((Uri) p);
            else if (in.getClipData() != null && in.getClipData().getItemCount() > 0) us.add(in.getClipData().getItemAt(0).getUri());
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
            ArrayList<Parcelable> ps = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (ps != null) for (Parcelable p : ps) if (p instanceof Uri) us.add((Uri) p);
        } else if (Intent.ACTION_VIEW.equals(a)) {
            if (in.getData() != null) us.add(in.getData());
        }
        if (us.isEmpty()) return;
        in.setAction(Intent.ACTION_MAIN); // don't re-run on recreation
        // copy while we still hold the URI grant
        for (Uri u : us) { if (pageReady) enqueueUri(u); else pendingUris.add(u); }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_SAVE) {
            if (res != RESULT_OK || data == null || data.getData() == null || exportFile == null) { emit(put(ev("export"), "state", "cancel")); return; }
            final Uri u = data.getData(); final File f = exportFile;
            IO.execute(() -> {
                try (InputStream is = new FileInputStream(f); OutputStream os = getContentResolver().openOutputStream(u, "wt")) {
                    if (os == null) throw new java.io.IOException();
                    byte[] b = new byte[1 << 16]; int n;
                    while ((n = is.read(b)) > 0) os.write(b, 0, n);
                    emit(put(put(ev("export"), "state", "saved"), "name", f.getName()));
                } catch (Exception e) { emit(put(put(ev("export"), "state", "fail"), "text", "ذخیره نشد")); }
            });
            return;
        }
        if (res != RESULT_OK || data == null) return;
        if (req == REQ_IMPORT_MODEL) {
            if (data.getData() != null) LlmManager.get(this).importModel(data.getData(), displayName(data.getData()));
            return;
        }
        if (req == REQ_PICK) {
            if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) enqueueUri(data.getClipData().getItemAt(i).getUri());
            } else if (data.getData() != null) enqueueUri(data.getData());
        }
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req != REQ_PERM_REC) return;
        boolean mic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (mic) startRecService(); else emit(put(ev("recError"), "text", "برای ضبط، اجازهٔ دسترسی به میکروفون لازم است"));
    }

    // ---- events to the page ----
    private void emit(String json) {
        final MainActivity a = current != null ? current : this;
        a.runOnUiThread(() -> { if (a.web != null) a.web.evaluateJavascript("window.sn&&window.sn.onEvent(" + json + ")", null); });
    }
    private void emit(JSONObject o) { emit(o.toString()); }
    private static JSONObject ev(String type) { JSONObject o = new JSONObject(); try { o.put("type", type); } catch (Exception ignored) {} return o; }
    private static JSONObject put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (Exception ignored) {} return o; }
    private void toast(String t) { runOnUiThread(() -> Toast.makeText(this, t, Toast.LENGTH_SHORT).show()); }

    private String displayName(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) { String n = c.getString(0); if (n != null && !n.isEmpty()) return n; }
        } catch (Exception ignored) {}
        String n = u.getLastPathSegment();
        return n == null ? "فایل صوتی" : n.substring(n.lastIndexOf('/') + 1);
    }

    private static String extOf(String name) {
        int d = name.lastIndexOf('.');
        if (d < 0) return "bin";
        String e = name.substring(d + 1).toLowerCase(java.util.Locale.ROOT);
        return e.matches("[a-z0-9]{1,5}") ? e : "bin";
    }

    static String mimeOf(String name) {
        String n = name == null ? "" : name.toLowerCase(java.util.Locale.ROOT);
        if (n.endsWith(".pdf")) return "application/pdf";
        if (n.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    // ---- transcription queue ----
    private void enqueueUri(Uri u) {
        final Job j = new Job(); j.uri = u; j.kind = "audio"; j.name = displayName(u); j.imported = true;
        if (!busy && queue.isEmpty()) { queue.add(j); pump(); return; }   // copied by the job itself
        // already busy: copy it into app storage now, while the URI grant is still valid, then queue it
        IO.execute(() -> {
            try {
                File f = new File(Db.get(this).audioDir(), "imp-" + System.currentTimeMillis() + "." + extOf(j.name));
                try (InputStream is = getContentResolver().openInputStream(u); OutputStream os = new FileOutputStream(f)) {
                    if (is == null) throw new java.io.IOException("open");
                    byte[] b = new byte[1 << 16]; int n;
                    while ((n = is.read(b)) > 0) os.write(b, 0, n);
                }
                j.file = f;
                runOnUiThread(() -> { queue.add(j); pump(); toast("«" + j.name + "» در صف تبدیل است"); });
            } catch (Exception e) { toast("خواندن «" + j.name + "» ممکن نشد"); }
        });
    }
    private void enqueueRecording(File f, double secs) {
        getSharedPreferences("sn", MODE_PRIVATE).edit().remove("pendingRec").remove("pendingRecSec").apply();
        Job j = new Job(); j.file = f; j.kind = "rec"; j.name = recTitle(); j.seconds = secs;
        queue.add(j); pump();
        emit(ev("recDone"));
    }
    private void pump() {
        if (busy || queue.isEmpty()) return;
        start(queue.poll());
    }

    private static final String[] MONTHS = {"فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"};
    static int[] jalali(int gy, int gm, int gd) {
        int[] gdm = {0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334};
        int gy2 = gm > 2 ? gy + 1 : gy;
        long days = 355666 + 365L * gy + (gy2 + 3) / 4 - (gy2 + 99) / 100 + (gy2 + 399) / 400 + gd + gdm[gm - 1];
        int jy = -1595 + 33 * (int) (days / 12053); days %= 12053;
        jy += 4 * (int) (days / 1461); days %= 1461;
        if (days > 365) { jy += (int) ((days - 1) / 365); days = (days - 1) % 365; }
        int jm, jd;
        if (days < 186) { jm = 1 + (int) (days / 31); jd = 1 + (int) (days % 31); }
        else { jm = 7 + (int) ((days - 186) / 30); jd = 1 + (int) ((days - 186) % 30); }
        return new int[]{jy, jm, jd};
    }
    private static String recTitle() {
        Calendar c = Calendar.getInstance();
        int[] j = jalali(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
        return RecordService.fa("ضبط " + j[2] + " " + MONTHS[j[1] - 1] + " " + j[0] + "، ساعت "
                + String.format(java.util.Locale.US, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE)));
    }

    /** v1 joinWords, in Java: words -> text. */
    static String joinWords(JSONArray ws) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < ws.length(); i++) {
            JSONObject w = ws.optJSONObject(i);
            if (w == null) continue;
            String t = w.optString("text", "");
            if (s.length() == 0) { s.append(t.replaceFirst("^\n+", "")); continue; }
            if (w.optBoolean("join") || t.startsWith("\n") || s.charAt(s.length() - 1) == '\n') s.append(t);
            else s.append(' ').append(t);
        }
        return s.toString().replaceAll("[ \t]+\n", "\n").trim();
    }

    private void start(Job job) {
        busy = true; cancel = false;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        emit(put(put(put(ev("start"), "name", job.name), "kind", job.kind), "dur", job.seconds));
        final long t0 = System.currentTimeMillis();
        EXEC.execute(() -> {
            long f = 0;
            File audio = job.file;
            boolean keepAudio = false;
            final JSONArray words = new JSONArray();
            double dur = job.seconds;
            try {
                Db db = Db.get(this);
                if (audio == null) {
                    emit(put(put(ev("stage"), "p", 0), "text", "در حال خواندن فایل…"));
                    audio = new File(db.audioDir(), "imp-" + System.currentTimeMillis() + "." + extOf(job.name));
                    try (InputStream is = getContentResolver().openInputStream(job.uri); OutputStream os = new FileOutputStream(audio)) {
                        if (is == null) throw new java.io.IOException("open");
                        byte[] b = new byte[1 << 16]; int n;
                        while ((n = is.read(b)) > 0) { if (cancel) throw new InterruptedException(); os.write(b, 0, n); }
                    }
                }
                String[] sel = ensureModels();
                if (cancel) throw new InterruptedException();
                f = Asr.fileNew(models, Asr.b(sel[1]), 0);
                if (f == 0) throw new Exception(Asr.error());
                final long file = f;
                final float[] chunk = new float[16000];
                final int[] fill = {0};
                final long[] lastEmit = {0};
                emit(put(put(ev("stage"), "p", 0), "text", "در حال تبدیل…"));
                dur = AudioDecoder.decode(audio.getPath(), (buf, n, p) -> {
                    int i = 0;
                    while (i < n) {
                        int k = Math.min(n - i, chunk.length - fill[0]);
                        System.arraycopy(buf, i, chunk, fill[0], k);
                        fill[0] += k; i += k;
                        if (fill[0] == chunk.length) {
                            String w = Asr.s(Asr.push(file, chunk, fill[0]));
                            fill[0] = 0;
                            long now = System.currentTimeMillis();
                            if (w.length() > 2) { addAll(words, w); emit("{\"type\":\"words\",\"p\":" + p + ",\"words\":" + w + "}"); }
                            else if (now - lastEmit[0] > 150) { lastEmit[0] = now; emit(put(ev("progress"), "p", p)); }
                        }
                    }
                }, () -> cancel);
                if (cancel) throw new InterruptedException();
                if (fill[0] > 0) {
                    String w = Asr.s(Asr.push(file, chunk, fill[0]));
                    if (w.length() > 2) { addAll(words, w); emit("{\"type\":\"words\",\"p\":1,\"words\":" + w + "}"); }
                }
                emit(put(put(ev("stage"), "p", 1), "text", "در حال نهایی‌سازی…"));
                addAll(words, Asr.s(Asr.finish(file)));
                String text = joinWords(words);
                Long folder = destFolder();
                long id = db.insertItem(job.kind, job.name, folder, dur, (System.currentTimeMillis() - t0) / 1000.0, text, text,
                        audio.getPath(), words.toString(), 0);
                keepAudio = true;
                emit(put(put(ev("done"), "id", id), "kind", job.kind));
            } catch (InterruptedException e) {
                if ("rec".equals(job.kind) && audio != null && audio.exists()) { keepAudio = saveUntranscribed(job, audio, dur, "تبدیل لغو شد؛ صدای ضبط‌شده نگه داشته شد."); }
                else emit(ev("cancelled"));
            } catch (NoLanguageException e) {
                if ("rec".equals(job.kind) && audio != null && audio.exists()) keepAudio = saveUntranscribed(job, audio, dur, "هنوز زبانی دانلود نشده؛ صدای ضبط‌شده نگه داشته شد.");
                emit(ev("needLang"));
            } catch (AudioDecoder.NoAudioException e) {
                emit(put(ev("error"), "text", "این فایل صدا ندارد"));
            } catch (Throwable e) {
                String m = e.getMessage();
                if ("rec".equals(job.kind) && audio != null && audio.exists()) keepAudio = saveUntranscribed(job, audio, dur, "تبدیل ممکن نشد؛ صدای ضبط‌شده نگه داشته شد.");
                else emit(put(ev("error"), "text", "تبدیل این فایل ممکن نشد" + (m != null && !m.isEmpty() ? " (" + m + ")" : "")));
            } finally {
                if (f != 0) Asr.fileFree(f);
                if (!keepAudio && audio != null && job.imported) audio.delete();
                busy = false;
                final MainActivity a = current != null ? current : MainActivity.this;
                a.runOnUiThread(() -> { a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); a.pump(); });
            }
        });
    }

    /** A recording is never lost: if it can't be transcribed it is saved with empty text (and its audio). */
    private boolean saveUntranscribed(Job job, File audio, double dur, String msg) {
        try {
            long id = Db.get(this).insertItem("rec", job.name, destFolder(), dur > 0 ? dur : job.seconds, 0, "", "", audio.getPath(), null, 0);
            emit(put(put(put(ev("done"), "id", id), "kind", "rec"), "note", msg));
            return true;
        } catch (Exception e) { return false; }
    }

    private Long destFolder() {
        String v = Db.get(this).meta("destFolder");
        try { return v == null || v.isEmpty() ? null : Long.parseLong(v); } catch (Exception e) { return null; }
    }

    private static void addAll(JSONArray to, String json) {
        try { JSONArray a = new JSONArray(json); for (int i = 0; i < a.length(); i++) to.put(a.get(i)); } catch (Exception ignored) {}
    }

    /** Gradle's asset merger un-gzips "*.gz" assets (stored deflated as "models/<n>"); the plain aapt2 build keeps "<n>.gz". */
    private InputStream openModelAsset(String n) throws java.io.IOException {
        try {
            return new java.io.BufferedInputStream(getAssets().open("models/" + n), 1 << 16);
        } catch (java.io.FileNotFoundException e) {
            return new GZIPInputStream(getAssets().open("models/" + n + ".gz"), 1 << 16);
        }
    }

    /** No language pack yet: the page opens the language screen. */
    static final class NoLanguageException extends Exception { NoLanguageException() { super("no language"); } }

    /** On EXEC: unpack the bundled VAD + paragraph models once, load the chosen language pack (reloading when the
     *  choice changed to another pack), pin to the big cores. Returns {pack, lang}. */
    private String[] ensureModels() throws Exception { return ensureModels(false); }
    private String[] ensureModels(boolean quiet) throws Exception {
        String[] sel = AsrManager.get(this).selected();
        if (sel == null) throw new NoLanguageException();
        if (models != 0 && !sel[0].equals(loadedPack)) freeModels();
        if (models == 0) {
            File dir = new File(getFilesDir(), "models");
            File marker = new File(dir, "version");
            String[] names = {"silero_vad.onnx", "tinypar.tpar"};
            boolean ok = marker.exists() && MODEL_VERSION.equals(readSmall(marker));
            for (String n : names) ok &= new File(dir, n).exists();
            if (!ok) {
                if (!quiet) emit(put(put(ev("stage"), "p", 0), "text", "آماده‌سازی (فقط بار اول)…"));
                dir.mkdirs();
                for (String n : names) {
                    File out = new File(dir, n + ".part");
                    try (InputStream is = openModelAsset(n);
                         OutputStream os = new FileOutputStream(out)) {
                        byte[] b = new byte[1 << 16]; int k;
                        while ((k = is.read(b)) > 0) os.write(b, 0, k);
                    }
                    if (!out.renameTo(new File(dir, n))) throw new java.io.IOException("rename");
                }
                try (OutputStream os = new FileOutputStream(marker)) { os.write(MODEL_VERSION.getBytes(StandardCharsets.UTF_8)); }
            }
            File asr = AsrManager.get(this).modelFile(sel[0]);
            if (!quiet) emit(put(put(ev("stage"), "p", 0), "text", "در حال بارگذاری مدل " + AsrManager.langName(sel[1]) + "…"));
            long m = Asr.load(Asr.b(asr.getPath()), Asr.b(new File(dir, names[0]).getPath()), Asr.b(new File(dir, names[1]).getPath()));
            if (m == 0) {
                marker.delete();
                throw new Exception(Asr.error());
            }
            models = m;
            loadedPack = sel[0];
            if (!pinned) { pinned = true; bigCores = Asr.pinBigCores(); }
            int cpus = Runtime.getRuntime().availableProcessors();
            int t = bigCores > 0 ? Math.min(bigCores, 4) : Math.min(2, cpus);
            Asr.setThreads(models, Math.max(1, t));
        }
        return sel;
    }

    /** EXEC only: unload the language model (before deleting or switching its pack). */
    private static void freeModels() {
        if (models != 0) { Asr.free(models); models = 0; loadedPack = null; }
    }

    private static String readSmall(File f) {
        try (InputStream is = new FileInputStream(f)) {
            byte[] b = new byte[256]; int n = is.read(b);
            return n > 0 ? new String(b, 0, n, StandardCharsets.UTF_8) : "";
        } catch (Exception e) { return ""; }
    }

    // ---- recording ----
    private void startRecService() {
        Intent i = new Intent(this, RecordService.class).setAction(RecordService.ACT_START);
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
            emit(ev("recStarted"));
        } catch (Exception e) { emit(put(ev("recError"), "text", "شروع ضبط ممکن نشد")); }
    }
    private void recAction(String a) {
        try { startService(new Intent(this, RecordService.class).setAction(a)); } catch (Exception ignored) {}
    }

    // ---- export ----
    private File exportDir() { File d = new File(getCacheDir(), "export"); d.mkdirs(); return d; }
    private void cleanExports() {
        File[] fs = exportDir().listFiles();
        if (fs != null) for (File f : fs) if (f.lastModified() < System.currentTimeMillis() - 3600_000L) f.delete();
    }
    private static String safeName(String n) {
        n = n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        if (n.startsWith(".")) n = "_" + n;
        return n.isEmpty() ? "sadanevis" : (n.length() > 80 ? n.substring(0, 80) : n);
    }
    private byte[] asset(String p) throws Exception {
        try (InputStream is = getAssets().open(p)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] b = new byte[1 << 15]; int n;
            while ((n = is.read(b)) > 0) bo.write(b, 0, n);
            return bo.toByteArray();
        }
    }

    private void exportReady(File f, String mode) {
        exportFile = f; exportMime = mimeOf(f.getName());
        runOnUiThread(() -> {
            if ("share".equals(mode)) {
                Uri u = ShareProvider.uriFor(f);
                Intent i = new Intent(Intent.ACTION_SEND).setType(exportMime).putExtra(Intent.EXTRA_STREAM, u)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(ClipData.newRawUri(f.getName(), u));
                try { startActivity(Intent.createChooser(i, "اشتراک فایل")); emit(put(ev("export"), "state", "shared")); }
                catch (Exception e) { emit(put(put(ev("export"), "state", "fail"), "text", "برنامه‌ای برای اشتراک پیدا نشد")); }
            } else {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(exportMime)
                        .putExtra(Intent.EXTRA_TITLE, f.getName());
                try { startActivityForResult(i, REQ_SAVE); }
                catch (Exception e) { emit(put(put(ev("export"), "state", "fail"), "text", "انتخابگر فایل پیدا نشد")); }
            }
        });
    }

    private void exportPdf(final String name, final String html, final String mode) {
        runOnUiThread(() -> {
            final File out = new File(exportDir(), name);
            final WebView wv = new WebView(this);
            pdfView = wv;
            wv.getSettings().setJavaScriptEnabled(false);
            wv.getSettings().setAllowFileAccess(true);
            wv.setWebViewClient(new WebViewClient() {
                boolean fired;
                @Override public void onPageFinished(WebView v, String url) {
                    if (fired) return; fired = true;
                    ui.postDelayed(() -> printPdf(wv, name, out, mode), 600);   // let the web font settle
                }
            });
            wv.loadDataWithBaseURL("file:///android_asset/web/", html, "text/html", "utf-8", null);
        });
    }

    private PrintAttributes pdfAttrs() {
        return new PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 300, 300))
                .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                .setMinMargins(new PrintAttributes.Margins(600, 650, 600, 650))
                .build();
    }

    private void printPdf(WebView wv, String name, File out, String mode) {
        try {
            PrintDocumentAdapter ad = wv.createPrintDocumentAdapter(name);
            PdfPrint.print(ad, pdfAttrs(), out, (ok, err) -> runOnUiThread(() -> {
                if (ok) { pdfView = null; exportReady(out, mode); }
                else systemPrint(wv, name);
            }));
        } catch (Throwable t) {
            systemPrint(wv, name);
        }
    }

    /** Fallback: Android's print dialog ("Save as PDF"). */
    private void systemPrint(WebView wv, String name) {
        try {
            PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
            pm.print(name, wv.createPrintDocumentAdapter(name), pdfAttrs());
            emit(put(put(ev("export"), "state", "print"), "text", "در صفحهٔ چاپ، «ذخیره به‌صورت PDF» را انتخاب کنید"));
        } catch (Throwable t) {
            emit(put(put(ev("export"), "state", "fail"), "text", "ساخت PDF ممکن نشد"));
        }
        ui.postDelayed(() -> { if (pdfView == wv) pdfView = null; }, 120_000);
    }

    // ---- page bridge ----
    private final class Bridge {
        @JavascriptInterface public void ready() {
            runOnUiThread(() -> {
                pageReady = true;
                for (Uri u : pendingUris) enqueueUri(u);
                pendingUris.clear();
                SharedPreferences sp = getSharedPreferences("sn", MODE_PRIVATE);
                String pr = sp.getString("pendingRec", null);
                if (pr != null && new File(pr).exists() && "idle".equals(RecordService.state)) enqueueRecording(new File(pr), sp.getFloat("pendingRecSec", 0));
                else if (pr != null) sp.edit().remove("pendingRec").apply();
                if (queue.isEmpty() && !busy) EXEC.execute(() -> { try { if (!busy && AsrManager.get(MainActivity.this).anyInstalled()) ensureModelsQuiet(); } catch (Exception ignored) {} });
                else if (busy) emit(ev("busy"));
            });
        }
        @JavascriptInterface public boolean isSystemDark() { return MainActivity.this.isSystemDark(); }
        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "2.0"; }
        }
        @JavascriptInterface public boolean isBusy() { return busy; }
        @JavascriptInterface public void setDark(boolean dark) { runOnUiThread(() -> setBars(dark)); }
        // ---- on-device AI (LlmManager) ----
        // ---- speech language packs ----
        @JavascriptInterface public String asrState() { return AsrManager.get(MainActivity.this).state().toString(); }
        @JavascriptInterface public void asrRefresh() { AsrManager.get(MainActivity.this).emitState(); }
        @JavascriptInterface public void asrDownload(String id) { AsrManager.get(MainActivity.this).download(id); runOnUiThread(() -> getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)); }
        @JavascriptInterface public void asrPause() { AsrManager.get(MainActivity.this).pause(); }
        @JavascriptInterface public void asrCancelDl(String id) { AsrManager.get(MainActivity.this).cancelDownload(id); }
        @JavascriptInterface public void asrSelect(String pack, String lang) {
            AsrManager.get(MainActivity.this).select(pack, lang);
            // warm the new model up in the background
            EXEC.execute(() -> { try { if (!busy) ensureModelsQuiet(); } catch (Exception ignored) {} });
        }
        @JavascriptInterface public void asrDelete(String id) {
            if (busy && id.equals(loadedPack)) { emit(put(ev("toast"), "text", "این زبان در حال استفاده است؛ بعد از پایان تبدیل حذف کنید.")); return; }
            EXEC.execute(() -> {
                if (id.equals(loadedPack)) freeModels();
                AsrManager.get(MainActivity.this).delete(id);
            });
        }
        @JavascriptInterface public String aiState() { return LlmManager.get(MainActivity.this).state().toString(); }
        @JavascriptInterface public void aiRefresh() { LlmManager.get(MainActivity.this).emitState(); }
        @JavascriptInterface public void aiDownload(String id) { LlmManager.get(MainActivity.this).download(id); runOnUiThread(() -> getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)); }
        @JavascriptInterface public void aiPause() { LlmManager.get(MainActivity.this).pause(); }
        @JavascriptInterface public void aiCancelDl(String id) { LlmManager.get(MainActivity.this).cancelDownload(id); }
        @JavascriptInterface public void aiDelete(String id) { LlmManager.get(MainActivity.this).delete(id); }
        @JavascriptInterface public void aiSetPref(String k, String v) { LlmManager.get(MainActivity.this).setPref(k, v); }
        @JavascriptInterface public void aiGenerate(String id, String prompt, String params) { LlmManager.get(MainActivity.this).generate(id, prompt, params); }
        @JavascriptInterface public void aiCancel() { LlmManager.get(MainActivity.this).cancel(); }
        @JavascriptInterface public int aiCount(String text) { return LlmManager.get(MainActivity.this).count(text); }
        @JavascriptInterface public String aiFormat(String messages) { return LlmManager.get(MainActivity.this).format(messages); }
        @JavascriptInterface public void aiImport() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");   // .gguf has no registered MIME type
                try { startActivityForResult(i, REQ_IMPORT_MODEL); } catch (Exception e) { toast("انتخابگر فایل پیدا نشد"); }
            });
        }

        @JavascriptInterface public void pickFile() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/*", "video/*", "application/ogg", "application/octet-stream"});
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(i, REQ_PICK); }
                catch (Exception e) {
                    Intent g = new Intent(Intent.ACTION_GET_CONTENT);
                    g.addCategory(Intent.CATEGORY_OPENABLE);
                    g.setType("audio/*");
                    try { startActivityForResult(g, REQ_PICK); } catch (Exception e2) { toast("انتخابگر فایل پیدا نشد"); }
                }
            });
        }
        @JavascriptInterface public void cancel() { cancel = true; }
        @JavascriptInterface public void copy(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("صدانویس", text));
            });
        }
        @JavascriptInterface public void share(String text) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "اشتراک متن"));
            });
        }
        @JavascriptInterface public void saveTxt(String name, String text) { exportDoc("txt", name, text, "save"); }

        /** Database & settings. Returns JSON: {ok:true, data} or {ok:false, error}. */
        @JavascriptInterface public String call(String op, String args) {
            JSONObject r = new JSONObject();
            try {
                Db db = Db.get(MainActivity.this);
                JSONObject a = args == null || args.isEmpty() ? new JSONObject() : new JSONObject(args);
                Object data = null;
                switch (op) {
                    case "list": data = db.list(a); break;
                    case "get": data = db.getItem(a.getLong("id")); break;
                    case "counts": data = db.counts(); break;
                    case "folders": data = db.folders(); break;
                    case "saveFolder": data = db.saveFolder(a); break;
                    case "deleteFolder": db.deleteFolder(a.getLong("id")); break;
                    case "update": data = db.update(a.getLong("id"), a.getJSONObject("fields")); break;
                    case "trash": stopPlayerFor(a.getLong("id")); db.trash(a.getLong("id")); break;
                    case "restore": db.restore(a.getLong("id")); break;
                    case "deleteForever": stopPlayerFor(a.getLong("id")); db.deleteForever(a.getLong("id")); break;
                    case "emptyTrash": data = db.emptyTrash(); break;
                    case "purge": data = db.purge(); break;
                    case "createNote": {
                        Object fo = a.opt("folder");
                        String text = a.optString("text", "");
                        data = db.insertItem("note", a.optString("title", "یادداشت"), fo instanceof Number ? ((Number) fo).longValue() : null,
                                0, 0, text, null, null, null, 0);
                        break;
                    }
                    case "migrate": data = db.migrateV1(a.getJSONArray("items")); break;
                    case "getPref": { String v = db.meta(a.getString("k")); data = v == null ? JSONObject.NULL : v; break; }
                    case "setPref": db.setMeta(a.getString("k"), a.optString("v", "")); break;
                    case "chats": data = db.chats(); break;
                    case "chatNew": data = db.chatNew(); break;
                    case "chatGet": data = db.chatGet(a.getLong("id")); break;
                    case "chatAppend": data = db.chatAppend(a.getLong("id"), a.getString("role"), a.optString("content", ""), a.optBoolean("stopped"),
                            a.has("stats") ? a.optJSONObject("stats") == null ? null : a.optJSONObject("stats").toString() : null); break;
                    case "chatPopLast": db.chatPopLast(a.getLong("id")); break;
                    case "chatRename": db.chatRename(a.getLong("id"), a.optString("title", "")); break;
                    case "chatSetAttach": db.chatSetAttach(a.getLong("id"), a.optJSONArray("attach")); break;
                    case "chatDelete": db.chatDelete(a.getLong("id")); break;
                    default: throw new IllegalArgumentException("op " + op);
                }
                r.put("ok", true); r.put("data", data == null ? JSONObject.NULL : data);
            } catch (Throwable e) {
                put(r, "ok", false); put(r, "error", String.valueOf(e.getMessage()));
            }
            return r.toString();
        }

        // recording
        @JavascriptInterface public void recStart() {
            runOnUiThread(() -> {
                List<String> need = new ArrayList<>();
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO);
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    need.add(Manifest.permission.POST_NOTIFICATIONS);
                boolean micOk = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                if (need.isEmpty() || (micOk && getSharedPreferences("sn", MODE_PRIVATE).getBoolean("askedNotif", false))) { startRecService(); return; }
                getSharedPreferences("sn", MODE_PRIVATE).edit().putBoolean("askedNotif", true).apply();
                requestPermissions(need.toArray(new String[0]), REQ_PERM_REC);
            });
        }
        @JavascriptInterface public void recPause() { recAction(RecordService.ACT_PAUSE); }
        @JavascriptInterface public void recResume() { recAction(RecordService.ACT_RESUME); }
        @JavascriptInterface public void recStop() { recAction(RecordService.ACT_STOP); }
        @JavascriptInterface public void recCancel() { recAction(RecordService.ACT_CANCEL); }
        @JavascriptInterface public String recStatus() {
            JSONObject o = new JSONObject();
            put(o, "state", RecordService.state); put(o, "ms", RecordService.elapsedMs()); put(o, "level", (double) RecordService.level());
            return o.toString();
        }

        // player (the app's own audio copy of an item)
        @JavascriptInterface public boolean playerOpen(long id) {
            synchronized (pl) {
                if (player != null && playerItem == id) return true;
                if (player != null) { player.release(); player = null; playerItem = -1; }
                String p = Db.get(MainActivity.this).audioPath(id);
                if (p == null || !new File(p).exists()) return false;
                try {
                    MediaPlayer m = new MediaPlayer();
                    m.setDataSource(p);
                    m.prepare();
                    m.setOnCompletionListener(mp -> emit(ev("playerEnd")));
                    player = m; playerItem = id;
                    return true;
                } catch (Exception e) { return false; }
            }
        }
        @JavascriptInterface public void playerPlay() {
            synchronized (pl) {
                if (player == null) return;
                try {
                    if (Build.VERSION.SDK_INT >= 23) player.setPlaybackParams(new PlaybackParams().setSpeed(speed));
                    player.start();
                } catch (Exception e) { try { player.start(); } catch (Exception ignored) {} }
            }
        }
        @JavascriptInterface public void playerPause() { synchronized (pl) { if (player != null && player.isPlaying()) player.pause(); } }
        @JavascriptInterface public void playerSeek(double sec) {
            synchronized (pl) {
                if (player == null) return;
                int ms = (int) Math.max(0, sec * 1000);
                if (Build.VERSION.SDK_INT >= 26) player.seekTo(ms, MediaPlayer.SEEK_CLOSEST); else player.seekTo(ms);
            }
        }
        @JavascriptInterface public void playerSpeed(double x) {
            synchronized (pl) {
                speed = (float) x;
                // setPlaybackParams starts a paused player on some versions: only apply while playing
                if (player != null && player.isPlaying() && Build.VERSION.SDK_INT >= 23) {
                    try { player.setPlaybackParams(new PlaybackParams().setSpeed(speed)); } catch (Exception ignored) {}
                }
            }
        }
        @JavascriptInterface public String playerState() {
            synchronized (pl) {
                JSONObject o = new JSONObject();
                if (player == null) { put(o, "open", false); return o.toString(); }
                put(o, "open", true); put(o, "id", playerItem);
                try { put(o, "pos", player.getCurrentPosition() / 1000.0); put(o, "dur", player.getDuration() / 1000.0); put(o, "playing", player.isPlaying()); }
                catch (Exception e) { put(o, "pos", 0); }
                put(o, "speed", (double) speed);
                return o.toString();
            }
        }
        @JavascriptInterface public void playerClose() { synchronized (pl) { if (player != null) { player.release(); player = null; playerItem = -1; } } }

        /** kind: txt | docx | pdf | png; payload: text | JSON | HTML | base64 PNG; mode: save | share */
        @JavascriptInterface public void exportDoc(String kind, String name, String payload, String mode) {
            final String fname = safeName(name);
            if ("pdf".equals(kind)) { exportPdf(fname, payload, mode); return; }
            IO.execute(() -> {
                try {
                    cleanExports();
                    File out = new File(exportDir(), fname);
                    byte[] bytes;
                    if ("txt".equals(kind)) bytes = payload.getBytes(StandardCharsets.UTF_8);
                    else if ("png".equals(kind)) bytes = Base64.decode(payload, Base64.DEFAULT);
                    else if ("docx".equals(kind)) {
                        JSONObject p = new JSONObject(payload);
                        DocxWriter w = new DocxWriter();
                        w.title = p.optString("title"); w.meta = p.optString("meta");
                        w.text = p.optString("text");
                        JSONArray s = p.optJSONArray("summary");
                        if (s != null) { w.summary = new ArrayList<>(); for (int i = 0; i < s.length(); i++) w.summary.add(s.optString(i)); }
                        String png = p.optString("png", "");
                        if (!png.isEmpty()) w.diagramPng = Base64.decode(png, Base64.DEFAULT);
                        try { w.fontRegular = asset("fonts/Vazirmatn-Regular.ttf"); w.fontBold = asset("fonts/Vazirmatn-Bold.ttf"); } catch (Exception ignored) {}
                        bytes = w.toBytes();
                    } else throw new IllegalArgumentException(kind);
                    try (OutputStream os = new FileOutputStream(out)) { os.write(bytes); }
                    exportReady(out, mode);
                } catch (Throwable e) {
                    emit(put(put(ev("export"), "state", "fail"), "text", "ساخت فایل ممکن نشد"));
                }
            });
        }
    }

    private void stopPlayerFor(long id) {
        synchronized (pl) { if (player != null && playerItem == id) { player.release(); player = null; playerItem = -1; } }
    }

    /** Warm-up after launch: unpack + load the model in the background so the first file starts fast. */
    private void ensureModelsQuiet() throws Exception { ensureModels(true); }
}
