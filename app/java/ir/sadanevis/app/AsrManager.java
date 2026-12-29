// صدانویس — GPL-3.0-or-later. Speech-recognition language packs: catalog (tinyasr models on Hugging Face),
// resumable download (same mirror as the AI models, pause/resume, retry, free-space check, SHA-256 of the .gz),
// unpack to .tzf, delete, and the chosen transcription language. No language ships inside the APK.
// The page gets JSON events: asrState (whole state) and asrDl (download progress).
package ir.sadanevis.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.wifi.WifiManager;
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
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

final class AsrManager {
    interface Emitter { void emit(String json); }

    /** A tinyasr model file: one download, one or more languages (exact codes from the model's text settings). */
    static final class Pack {
        final String id, sha256; final long size; final String[] langs;
        Pack(String id, long size, String sha, String langs) { this.id = id; this.size = size; this.sha256 = sha; this.langs = langs.split(","); }
        String gz() { return id + ".tzf.gz"; }
        String tzf() { return id + ".tzf"; }
    }

    /** Sizes and SHA-256 are the Hugging Face LFS values of TelegramMessenger/TinyASR models/ (checked 2026-12-29). */
    static final Pack[] PACKS = {
        new Pack("fa", 35815690L, "88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f", "fa"),
        new Pack("en-es-it-pt", 32201841L, "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20", "en,es,it,pt"),
        new Pack("ar", 31288180L, "ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3", "ar,ar-EG,ar-Levantine,ar-Gulf,ar-IQ,ar-MA,ar-DZ,ar-TN,ar-LY,ar-SD,ar-YE,ar-MR"),
        new Pack("hi-mr-ur", 31845582L, "e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed", "hi,mr,ur"),
        new Pack("tr-az", 31313496L, "8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78", "tr,az"),
        new Pack("en-ru-uk", 33400935L, "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53", "en,ru,uk"),
        new Pack("fr-de", 32274593L, "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226", "fr,de"),
        new Pack("am", 36730123L, "51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827", "am"),
        new Pack("be", 36771925L, "550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744", "be"),
        new Pack("bg-sr-hr-bs-sl-mk", 36792910L, "5a0818f88129b4ca15a6e5684901329a056661d9b8b8025d69ac8bb242d9d189", "bg,sr,sr_latn,hr,bs,sl,mk"),
        new Pack("bn", 35834382L, "acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791", "bn"),
        new Pack("el", 35845004L, "d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361", "el"),
        new Pack("en-km", 30127841L, "3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590", "km"),
        new Pack("gu-bn-pa-si-or-as", 38290793L, "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d", "gu,bn,pa,si,or,as"),
        new Pack("he", 37799563L, "dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365", "he"),
        new Pack("hu-fi-et", 37774766L, "1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353", "hu,fi,et"),
        new Pack("id-ms", 31307736L, "5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac", "id,ms"),
        new Pack("ja", 38764152L, "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7", "ja,ja-Hira,ja-Kana"),
        new Pack("ka-hy", 36813389L, "28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b", "ka,hy"),
        new Pack("kk-ky", 37766858L, "9af0bc3bb49824d7c5e02a9f81118b19d5d8984af75479a8ab18e8e0ccc7bd12", "kk,ky"),
        new Pack("ko", 37771646L, "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0", "ko"),
        new Pack("ku", 36787158L, "142e1985f19571e75761fecd7d40d27d67f6c21090e4245cdebbb28205b08ae8", "ku-Kurmanji,ku-Sorani"),
        new Pack("lt-lv", 36807639L, "908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991", "lt,lv"),
        new Pack("mn", 36715471L, "4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295", "mn"),
        new Pack("my", 35838550L, "d0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce", "my"),
        new Pack("nl-sv-no-da-is-af", 38278216L, "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234", "nl,sv,no-Bokmål,no-Nynorsk,da,is,af"),
        new Pack("pl-cs-sk", 31813763L, "66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd", "pl,cs,sk"),
        new Pack("ro-sq", 36809390L, "3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91", "ro,sq"),
        new Pack("ta-te-kn-ml", 38749394L, "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853", "ta,te,kn,ml"),
        new Pack("tg", 36742394L, "362f72d70df36b7c7dfeb78b440165d2c3035468dcb39eed0997aa371ebe2f69", "tg"),
        new Pack("th-lo", 36804870L, "0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8", "th,lo"),
        new Pack("tk", 36778359L, "17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967", "tk"),
        new Pack("tt-ba", 37754681L, "3417ec872ce7cd9fff0935534a01d788d05b66d5c3e1b6c84f2b46d020442052", "tt,ba"),
        new Pack("uz", 34192838L, "28593eb4d94907077162a508c3953913e25ee1ae7e1c49888812e86e4a955546", "uz-Latn,uz-Cyrl"),
        new Pack("vi", 36794068L, "57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe", "vi"),
        new Pack("yue", 39728127L, "8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e", "yue"),
        new Pack("zh", 37248428L, "533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59", "zh-Hans,zh-Hant"),
    };
    static final String REPO = "TelegramMessenger/TinyASR";
    static final String DEFAULT_MIRROR = "https://huggingface.co";

    /** code -> {Persian name, native name} */
    static final Map<String, String[]> L = new LinkedHashMap<>();
    static {
        L.put("fa", new String[]{"فارسی", "فارسی"});
        L.put("en", new String[]{"انگلیسی", "English"});
        L.put("es", new String[]{"اسپانیایی", "Español"});
        L.put("it", new String[]{"ایتالیایی", "Italiano"});
        L.put("pt", new String[]{"پرتغالی", "Português"});
        L.put("ru", new String[]{"روسی", "Русский"});
        L.put("uk", new String[]{"اوکراینی", "Українська"});
        L.put("fr", new String[]{"فرانسوی", "Français"});
        L.put("de", new String[]{"آلمانی", "Deutsch"});
        L.put("ar", new String[]{"عربی (فصیح)", "العربية"});
        L.put("ar-EG", new String[]{"عربی مصری", "مصري"});
        L.put("ar-Levantine", new String[]{"عربی شامی", "شامي"});
        L.put("ar-Gulf", new String[]{"عربی خلیجی", "خليجي"});
        L.put("ar-IQ", new String[]{"عربی عراقی", "عراقي"});
        L.put("ar-MA", new String[]{"عربی مراکشی", "مغربي"});
        L.put("ar-DZ", new String[]{"عربی الجزایری", "جزائري"});
        L.put("ar-TN", new String[]{"عربی تونسی", "تونسي"});
        L.put("ar-LY", new String[]{"عربی لیبیایی", "ليبي"});
        L.put("ar-SD", new String[]{"عربی سودانی", "سوداني"});
        L.put("ar-YE", new String[]{"عربی یمنی", "يمني"});
        L.put("ar-MR", new String[]{"عربی موریتانیایی", "حساني"});
        L.put("am", new String[]{"امهری", "አማርኛ"});
        L.put("be", new String[]{"بلاروسی", "Беларуская"});
        L.put("bg", new String[]{"بلغاری", "Български"});
        L.put("sr", new String[]{"صربی (سیریلیک)", "Српски"});
        L.put("sr_latn", new String[]{"صربی (لاتین)", "Srpski"});
        L.put("hr", new String[]{"کرواتی", "Hrvatski"});
        L.put("bs", new String[]{"بوسنیایی", "Bosanski"});
        L.put("sl", new String[]{"اسلوونیایی", "Slovenščina"});
        L.put("mk", new String[]{"مقدونی", "Македонски"});
        L.put("bn", new String[]{"بنگالی", "বাংলা"});
        L.put("el", new String[]{"یونانی", "Ελληνικά"});
        L.put("km", new String[]{"خمر", "ខ្មែរ"});
        L.put("gu", new String[]{"گجراتی", "ગુજરાતી"});
        L.put("pa", new String[]{"پنجابی", "ਪੰਜਾਬੀ"});
        L.put("si", new String[]{"سینهالی", "සිංහල"});
        L.put("or", new String[]{"اوریا", "ଓଡ଼ିଆ"});
        L.put("as", new String[]{"آسامی", "অসমীয়া"});
        L.put("he", new String[]{"عبری", "עברית"});
        L.put("hi", new String[]{"هندی", "हिन्दी"});
        L.put("mr", new String[]{"مراتی", "मराठी"});
        L.put("ur", new String[]{"اردو", "اردو"});
        L.put("hu", new String[]{"مجاری", "Magyar"});
        L.put("fi", new String[]{"فنلاندی", "Suomi"});
        L.put("et", new String[]{"استونیایی", "Eesti"});
        L.put("id", new String[]{"اندونزیایی", "Bahasa Indonesia"});
        L.put("ms", new String[]{"مالایی", "Bahasa Melayu"});
        L.put("ja", new String[]{"ژاپنی", "日本語"});
        L.put("ja-Hira", new String[]{"ژاپنی (هیراگانا)", "ひらがな"});
        L.put("ja-Kana", new String[]{"ژاپنی (کاتاکانا)", "カタカナ"});
        L.put("ka", new String[]{"گرجی", "ქართული"});
        L.put("hy", new String[]{"ارمنی", "Հայերեն"});
        L.put("kk", new String[]{"قزاقی", "Қазақ"});
        L.put("ky", new String[]{"قرقیزی", "Кыргызча"});
        L.put("ko", new String[]{"کره‌ای", "한국어"});
        L.put("ku-Kurmanji", new String[]{"کردی کرمانجی", "Kurmancî"});
        L.put("ku-Sorani", new String[]{"کردی سورانی", "کوردیی ناوەندی"});
        L.put("lt", new String[]{"لیتوانیایی", "Lietuvių"});
        L.put("lv", new String[]{"لتونیایی", "Latviešu"});
        L.put("mn", new String[]{"مغولی", "Монгол"});
        L.put("my", new String[]{"برمه‌ای", "မြန်မာ"});
        L.put("nl", new String[]{"هلندی", "Nederlands"});
        L.put("sv", new String[]{"سوئدی", "Svenska"});
        L.put("no-Bokmål", new String[]{"نروژی (بوکمل)", "Norsk bokmål"});
        L.put("no-Nynorsk", new String[]{"نروژی (نینوشک)", "Norsk nynorsk"});
        L.put("da", new String[]{"دانمارکی", "Dansk"});
        L.put("is", new String[]{"ایسلندی", "Íslenska"});
        L.put("af", new String[]{"آفریکانس", "Afrikaans"});
        L.put("pl", new String[]{"لهستانی", "Polski"});
        L.put("cs", new String[]{"چکی", "Čeština"});
        L.put("sk", new String[]{"اسلواکی", "Slovenčina"});
        L.put("ro", new String[]{"رومانیایی", "Română"});
        L.put("sq", new String[]{"آلبانیایی", "Shqip"});
        L.put("ta", new String[]{"تامیلی", "தமிழ்"});
        L.put("te", new String[]{"تلوگو", "తెలుగు"});
        L.put("kn", new String[]{"کانارا", "ಕನ್ನಡ"});
        L.put("ml", new String[]{"مالایالام", "മലയാളം"});
        L.put("tg", new String[]{"تاجیکی", "Тоҷикӣ"});
        L.put("th", new String[]{"تایلندی", "ไทย"});
        L.put("lo", new String[]{"لائوسی", "ລາວ"});
        L.put("tk", new String[]{"ترکمنی", "Türkmen"});
        L.put("tr", new String[]{"ترکی استانبولی", "Türkçe"});
        L.put("az", new String[]{"آذربایجانی", "Azərbaycan"});
        L.put("tt", new String[]{"تاتاری", "Татар"});
        L.put("ba", new String[]{"باشقیری", "Башҡорт"});
        L.put("uz-Latn", new String[]{"ازبکی (لاتین)", "Oʻzbek"});
        L.put("uz-Cyrl", new String[]{"ازبکی (سیریلیک)", "Ўзбек"});
        L.put("vi", new String[]{"ویتنامی", "Tiếng Việt"});
        L.put("yue", new String[]{"کانتونی", "粵語"});
        L.put("zh-Hans", new String[]{"چینی (ساده)", "简体中文"});
        L.put("zh-Hant", new String[]{"چینی (سنتی)", "繁體中文"});
    }

    private static AsrManager inst;
    static synchronized AsrManager get(Context c) { if (inst == null) inst = new AsrManager(c.getApplicationContext()); return inst; }

    private final Context app;
    private final SharedPreferences prefs;
    volatile Emitter emitter;

    private volatile String dlId;
    private volatile boolean dlPause, dlCancel;
    private volatile long dlGot, dlTotal, dlSpeed;
    private volatile String dlState = "idle", dlError;
    private Thread dlThread;
    private long lastEmit;

    private AsrManager(Context c) {
        app = c; prefs = c.getSharedPreferences("asr", Context.MODE_PRIVATE);
        migrate();
    }

    /** Up to 3.0 the Persian model was bundled and unpacked to files/models/fa.tzf: keep it as the installed «fa» pack. */
    private void migrate() {
        try {
            File old = new File(new File(app.getFilesDir(), "models"), "fa.tzf");
            File dst = new File(dir(), "fa.tzf");
            if (old.exists() && old.length() > (1 << 20) && !dst.exists()) {
                if (old.renameTo(dst) && prefs.getString("lang", null) == null) prefs.edit().putString("pack", "fa").putString("lang", "fa").apply();
            }
            old.delete();
        } catch (Throwable ignored) {}
    }

    File dir() { File d = new File(app.getFilesDir(), "asr"); d.mkdirs(); return d; }
    static Pack pack(String id) { for (Pack p : PACKS) if (p.id.equals(id)) return p; return null; }
    File modelFile(String id) { Pack p = pack(id); return p == null ? null : new File(dir(), p.tzf()); }
    boolean installed(String id) { File f = modelFile(id); return f != null && f.exists() && f.length() > (1 << 20); }
    boolean anyInstalled() { for (Pack p : PACKS) if (installed(p.id)) return true; return false; }
    static boolean has(Pack p, String lang) { for (String l : p.langs) if (l.equals(lang)) return true; return false; }

    /** The chosen {pack, lang}; falls back to the first installed pack's first language; null when none is installed. */
    synchronized String[] selected() {
        String pk = prefs.getString("pack", null), lg = prefs.getString("lang", null);
        Pack p = pk == null ? null : pack(pk);
        if (p != null && installed(p.id) && lg != null && has(p, lg)) return new String[]{p.id, lg};
        for (Pack q : PACKS) if (installed(q.id)) {
            String l = q.langs[0];
            prefs.edit().putString("pack", q.id).putString("lang", l).apply();
            return new String[]{q.id, l};
        }
        return null;
    }
    synchronized void select(String packId, String lang) {
        Pack p = pack(packId);
        if (p == null || !installed(packId) || !has(p, lang)) return;
        prefs.edit().putString("pack", packId).putString("lang", lang).apply();
        emitState();
    }
    static String langName(String code) { String[] n = L.get(code); return n == null ? code : n[0]; }

    String mirror() {
        // shares the AI download source; a full .gguf URL there means nothing for these files
        String m = app.getSharedPreferences("ai", Context.MODE_PRIVATE).getString("mirror", DEFAULT_MIRROR);
        if (m == null || m.trim().isEmpty() || m.toLowerCase(Locale.ROOT).endsWith(".gguf")) return DEFAULT_MIRROR;
        return m.replaceAll("/+$", "");
    }
    String url(Pack p) { return mirror() + "/" + REPO + "/resolve/main/models/" + p.gz() + "?download=true"; }

    JSONObject state() {
        JSONObject o = new JSONObject();
        try {
            String[] sel = selected();
            o.put("pack", sel == null ? JSONObject.NULL : sel[0]);
            o.put("lang", sel == null ? JSONObject.NULL : sel[1]);
            o.put("langName", sel == null ? JSONObject.NULL : langName(sel[1]));
            o.put("free", new StatFs(dir().getPath()).getAvailableBytes());
            o.put("mirror", mirror());
            JSONArray ps = new JSONArray();
            for (Pack p : PACKS) {
                JSONObject x = new JSONObject();
                x.put("id", p.id); x.put("size", p.size);
                boolean inst = installed(p.id);
                x.put("installed", inst);
                if (inst) x.put("disk", modelFile(p.id).length());
                File part = new File(dir(), p.gz() + ".part");
                x.put("partial", part.exists() ? part.length() : 0);
                JSONArray ls = new JSONArray();
                for (String l : p.langs) {
                    String[] n = L.get(l);
                    JSONObject y = new JSONObject();
                    y.put("code", l); y.put("fa", n == null ? l : n[0]); y.put("native", n == null ? l : n[1]);
                    ls.put(y);
                }
                x.put("langs", ls);
                ps.put(x);
            }
            o.put("packs", ps);
            o.put("dl", dlJson());
        } catch (Exception ignored) {}
        return o;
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
    void emitState() { emit("asrState", state()); }
    private void emitDl() { lastEmit = System.currentTimeMillis(); emit("asrDl", dlJson()); }
    private void fail(String code, String msg) { dlState = "error"; dlError = msg; emit("asrDl", put(dlJson(), "code", code)); emitState(); }

    boolean downloading() { String s = dlState; return "starting".equals(s) || "downloading".equals(s) || "retry".equals(s) || "verifying".equals(s) || "unpacking".equals(s); }

    synchronized void download(String id) {
        final Pack p = pack(id);
        if (p == null || installed(id)) return;
        if (dlThread != null && dlThread.isAlive()) {
            if (id.equals(dlId)) return;
            emit("toast", put(new JSONObject(), "text", "دانلود زبان دیگری در جریان است"));
            return;
        }
        dlId = id; dlPause = false; dlCancel = false; dlError = null; dlState = "starting"; dlTotal = p.size; dlGot = 0; dlSpeed = 0;
        dlThread = new Thread(() -> runDownload(p), "asr-download");
        dlThread.start();
        emitState();
    }
    void pause() { dlPause = true; }
    void cancelDownload(String id) {
        if (dlThread != null && dlThread.isAlive() && id.equals(dlId)) { dlCancel = true; return; }
        Pack p = pack(id); if (p != null) new File(dir(), p.gz() + ".part").delete();
        if (id.equals(dlId)) { dlId = null; dlState = "idle"; dlError = null; }
        emitState();
    }

    /** Deletes the pack's files. The caller frees the loaded model first (MainActivity does, on its ASR thread). */
    void delete(String id) {
        Pack p = pack(id); if (p == null) return;
        new File(dir(), p.tzf()).delete();
        new File(dir(), p.gz() + ".part").delete();
        new File(dir(), p.tzf() + ".tmp").delete();
        if (id.equals(prefs.getString("pack", null))) prefs.edit().remove("pack").remove("lang").apply();
        emitState();
    }

    private void runDownload(Pack p) {
        File part = new File(dir(), p.gz() + ".part"), tmp = new File(dir(), p.tzf() + ".tmp"), dst = new File(dir(), p.tzf());
        PowerManager.WakeLock wl = null; WifiManager.WifiLock wf = null;
        try {
            wl = ((PowerManager) app.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sadanevis:asr-dl");
            wl.acquire(3600 * 1000L);
            WifiManager wm = (WifiManager) app.getSystemService(Context.WIFI_SERVICE);
            if (wm != null) { wf = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "sadanevis:asr-dl"); wf.acquire(); }
        } catch (Throwable ignored) {}
        int fails = 0;
        try {
            while (true) {
                long have = part.exists() ? part.length() : 0;
                dlGot = have;
                if (have >= p.size) break;
                // the .gz plus the unpacked model (about 1.3x) plus headroom
                long need = (p.size - have) + p.size * 14 / 10 + (16L << 20);
                long free = new StatFs(dir().getPath()).getAvailableBytes();
                if (free < need) { fail("space", "فضای خالی کافی نیست: حدود " + RecordService.fa(String.valueOf(need / 1048576)) + " مگابایت لازم است"); return; }
                dlState = "downloading"; emitDl();
                try {
                    downloadOnce(p, part, have);
                    fails = 0;
                } catch (java.io.InterruptedIOException | InterruptedException e) {
                    // paused / cancelled
                } catch (Exception e) {
                    if (dlPause || dlCancel) { /* below */ }
                    else if (++fails > 6) { fail("net", "ارتباط برقرار نشد. اینترنت یا منبع دانلود را بررسی کنید و «ادامه» را بزنید. (" + e.getMessage() + ")"); return; }
                    else {
                        dlState = "retry"; dlError = "تلاش دوباره (" + RecordService.fa(String.valueOf(fails)) + ")…"; emitDl();
                        try { Thread.sleep(Math.min(30000, 2000L << fails)); } catch (InterruptedException ignored) {}
                        dlError = null;
                    }
                }
                if (dlCancel) { part.delete(); dlState = "idle"; dlId = null; dlGot = 0; emitState(); return; }
                if (dlPause) { dlState = "paused"; emitState(); return; }
            }
            dlState = "verifying"; emitDl();
            String sha;
            try { sha = LlmManager.sha256(part); } catch (Exception e) { fail("io", "خواندن فایل دانلودشده ممکن نشد"); return; }
            if (!p.sha256.equalsIgnoreCase(sha)) { part.delete(); fail("checksum", "فایل دانلودشده سالم نبود (checksum)؛ دوباره دانلود کنید."); return; }
            dlState = "unpacking"; emitDl();
            try (InputStream is = new GZIPInputStream(new FileInputStream(part), 1 << 16); OutputStream os = new FileOutputStream(tmp)) {
                byte[] b = new byte[1 << 16]; int n;
                while ((n = is.read(b)) > 0) os.write(b, 0, n);
            } catch (Exception e) { tmp.delete(); fail("io", "باز کردن فایل زبان ممکن نشد: " + e.getMessage()); return; }
            byte[] head = new byte[4];
            try (InputStream is = new FileInputStream(tmp)) { if (is.read(head) != 4) head = new byte[4]; }
            if (head[0] != 'T' || head[1] != 'Z' || head[2] != 'F') { tmp.delete(); part.delete(); fail("bad", "فایل زبان معتبر نیست"); return; }
            dst.delete();
            if (!tmp.renameTo(dst)) { tmp.delete(); fail("io", "ذخیرهٔ فایل ممکن نشد"); return; }
            part.delete();
            synchronized (this) {
                String cur = prefs.getString("pack", null);
                if (cur == null || !installed(cur)) prefs.edit().putString("pack", p.id).putString("lang", p.langs[0]).apply();
            }
            dlState = "done"; dlId = null;
            emit("asrDl", put(dlJson(), "done", p.id));
            emitState();
        } catch (Throwable e) {
            fail("io", "دانلود ممکن نشد: " + e.getMessage());
        } finally {
            try { if (wl != null && wl.isHeld()) wl.release(); } catch (Throwable ignored) {}
            try { if (wf != null && wf.isHeld()) wf.release(); } catch (Throwable ignored) {}
        }
    }

    private void downloadOnce(Pack p, File part, long have) throws Exception {
        String u = url(p);
        HttpURLConnection c = null;
        for (int hop = 0; hop < 8; hop++) {   // follow redirects ourselves (huggingface -> CDN)
            c = (HttpURLConnection) new URL(u).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000); c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "Sadanevis/3.1 (Android)");
            c.setRequestProperty("Accept-Encoding", "identity");
            if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                u = new URL(new URL(u), c.getHeaderField("Location")).toString(); c.disconnect(); continue;
            }
            break;
        }
        int code = c.getResponseCode();
        if (code == 416) { c.disconnect(); return; }
        if (code != 200 && code != 206) { c.disconnect(); throw new java.io.IOException("HTTP " + code); }
        boolean append = code == 206 && have > 0;
        if (!append) have = 0;
        try (InputStream is = c.getInputStream(); RandomAccessFile out = new RandomAccessFile(part, "rw")) {
            out.setLength(have); out.seek(have);
            byte[] buf = new byte[1 << 17];
            long t0 = System.currentTimeMillis(), b0 = have; int n;
            while ((n = is.read(buf)) > 0) {
                if (dlPause || dlCancel) throw new InterruptedException();
                out.write(buf, 0, n); have += n; dlGot = have;
                long now = System.currentTimeMillis();
                if (now - lastEmit > 400) {
                    if (now - t0 > 1500) { dlSpeed = (have - b0) * 1000 / (now - t0); t0 = now; b0 = have; }
                    emitDl();
                }
                if (have >= p.size) break;
            }
        } finally { c.disconnect(); }
        if (have < p.size) throw new java.io.IOException("connection closed");
    }

    private static JSONObject put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (Exception ignored) {} return o; }
}
