// صدانویس — GPL-3.0-or-later. Local database (SQLite, survives app updates): items, folders, trash.
package ir.sadanevis.app;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * items: one transcript, recording or plain note.
 *   kind 'audio' (imported file) | 'rec' (in-app recording) | 'note' (typed note, no audio) | 'v1' (migrated history)
 *   text = current (edited) text, original = transcript as produced (for "restore original"), norm = search key of title+text,
 *   audio = absolute path of the app's own copy of the audio (deleted with the item), words file = files/words/<id>.json
 *   deleted_at = time it was moved to the trash (purged after 30 days), NULL when not in the trash.
 */
final class Db extends SQLiteOpenHelper {
    static final long TRASH_MS = 30L * 24 * 3600 * 1000;
    private static Db inst;
    private final Context app;

    static synchronized Db get(Context c) {
        if (inst == null) inst = new Db(c.getApplicationContext());
        return inst;
    }

    private Db(Context c) { super(c, "sadanevis.db", null, 2); app = c; }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT, emoji TEXT," +
                " created INTEGER, sort INTEGER DEFAULT 0)");
        db.execSQL("CREATE TABLE items(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT, folder INTEGER," +
                " created INTEGER, updated INTEGER, dur REAL DEFAULT 0, took REAL DEFAULT 0, text TEXT, original TEXT, norm TEXT," +
                " audio TEXT, has_words INTEGER DEFAULT 0, deleted_at INTEGER)");
        db.execSQL("CREATE INDEX items_folder ON items(folder)");
        db.execSQL("CREATE INDEX items_deleted ON items(deleted_at)");
        db.execSQL("CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)");
        createChats(db);
    }

    /** v2 (app 3.0): AI chat conversations. attach = JSON [{type:'item'|'folder', id, title}] */
    private static void createChats(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, created INTEGER, updated INTEGER, attach TEXT)");
        db.execSQL("CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, chat INTEGER NOT NULL, role TEXT NOT NULL," +
                " content TEXT, created INTEGER, stopped INTEGER DEFAULT 0, stats TEXT)");
        db.execSQL("CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat)");
    }

    /** 3.0 theme: the v2 folder colours (vivid) map onto the new muted palette around #C0D5E8. */
    static final String[][] OLD_TO_NEW_COLORS = {{"#6d4aff", "#3E5F7E"}, {"#e8488a", "#A86F78"}, {"#1e9bd7", "#5E86A8"}, {"#14a37f", "#4E8582"},
            {"#f08c1a", "#A88A5A"}, {"#d94848", "#9A7663"}, {"#8a5cf6", "#7E7397"}, {"#0f9fa8", "#6F8A62"}};

    @Override public void onUpgrade(SQLiteDatabase db, int o, int n) {
        if (o < 2) {
            createChats(db);
            for (String[] c : OLD_TO_NEW_COLORS) db.execSQL("UPDATE folders SET color=? WHERE lower(color)=?", new Object[]{c[1], c[0]});
        }
    }

    // ---------- chats ----------
    synchronized JSONArray chats() throws Exception {
        JSONArray out = new JSONArray();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT c.id, c.title, c.created, c.updated, c.attach," +
                " (SELECT COUNT(*) FROM messages m WHERE m.chat=c.id)," +
                " (SELECT content FROM messages m WHERE m.chat=c.id ORDER BY m.id DESC LIMIT 1) FROM chats c ORDER BY c.updated DESC", null)) {
            while (c.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("id", c.getLong(0)); o.put("title", c.getString(1)); o.put("created", c.getLong(2)); o.put("updated", c.getLong(3));
                JSONArray a = c.isNull(4) ? new JSONArray() : new JSONArray(c.getString(4));
                o.put("attachN", a.length()); o.put("count", c.getInt(5)); o.put("last", c.isNull(6) ? "" : c.getString(6));
                out.put(o);
            }
        }
        return out;
    }
    synchronized long chatNew() {
        ContentValues v = new ContentValues();
        long now = System.currentTimeMillis();
        v.put("title", "گفتگوی تازه"); v.put("created", now); v.put("updated", now); v.put("attach", "[]");
        return getWritableDatabase().insert("chats", null, v);
    }
    synchronized JSONObject chatGet(long id) throws Exception {
        SQLiteDatabase db = getReadableDatabase();
        JSONObject o = null;
        try (Cursor c = db.rawQuery("SELECT id, title, created, updated, attach FROM chats WHERE id=?", new String[]{"" + id})) {
            if (!c.moveToFirst()) return null;
            o = new JSONObject();
            o.put("id", c.getLong(0)); o.put("title", c.getString(1)); o.put("created", c.getLong(2)); o.put("updated", c.getLong(3));
            o.put("attach", c.isNull(4) ? new JSONArray() : new JSONArray(c.getString(4)));
        }
        JSONArray ms = new JSONArray();
        try (Cursor c = db.rawQuery("SELECT id, role, content, created, stopped FROM messages WHERE chat=? ORDER BY id", new String[]{"" + id})) {
            while (c.moveToNext()) {
                JSONObject m = new JSONObject();
                m.put("id", c.getLong(0)); m.put("role", c.getString(1)); m.put("content", c.getString(2)); m.put("created", c.getLong(3));
                if (c.getInt(4) != 0) m.put("stopped", true);
                ms.put(m);
            }
        }
        o.put("msgs", ms);
        return o;
    }
    synchronized long chatAppend(long chat, String role, String content, boolean stopped, String stats) {
        ContentValues v = new ContentValues();
        long now = System.currentTimeMillis();
        v.put("chat", chat); v.put("role", "assistant".equals(role) ? "assistant" : "user"); v.put("content", content);
        v.put("created", now); v.put("stopped", stopped ? 1 : 0); if (stats != null) v.put("stats", stats);
        long id = getWritableDatabase().insert("messages", null, v);
        ContentValues u = new ContentValues(); u.put("updated", now);
        getWritableDatabase().update("chats", u, "id=?", new String[]{"" + chat});
        return id;
    }
    synchronized void chatPopLast(long chat) {
        getWritableDatabase().execSQL("DELETE FROM messages WHERE id=(SELECT MAX(id) FROM messages WHERE chat=?)", new Object[]{chat});
    }
    synchronized void chatRename(long chat, String title) {
        ContentValues v = new ContentValues(); v.put("title", title);
        getWritableDatabase().update("chats", v, "id=?", new String[]{"" + chat});
    }
    synchronized void chatSetAttach(long chat, JSONArray attach) {
        ContentValues v = new ContentValues(); v.put("attach", attach == null ? "[]" : attach.toString());
        getWritableDatabase().update("chats", v, "id=?", new String[]{"" + chat});
    }
    synchronized void chatDelete(long chat) {
        getWritableDatabase().delete("messages", "chat=?", new String[]{"" + chat});
        getWritableDatabase().delete("chats", "id=?", new String[]{"" + chat});
    }

    // ---------- Persian search key (mirrors NLP.searchKey in assets/web/nlp.js) ----------
    static String searchKey(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.length());
        boolean space = true;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\u064A': case '\u0649': case '\u0626': c = '\u06CC'; break;           // ي ى ئ → ی
                case '\u0643': c = '\u06A9'; break;                                          // ك → ک
                case '\u06C0': case '\u0629': case '\u06D5': c = '\u0647'; break;            // ۀ ة → ه
                case '\u0623': case '\u0625': case '\u0671': case '\u0672': case '\u0673': case '\u0622': c = '\u0627'; break;
                case '\u0624': c = '\u0648'; break;
                default:
            }
            if (c >= '\u06F0' && c <= '\u06F9') c = (char) ('0' + (c - '\u06F0'));
            else if (c >= '\u0660' && c <= '\u0669') c = (char) ('0' + (c - '\u0660'));
            if ((c >= '\u064B' && c <= '\u065F') || c == '\u0670' || (c >= '\u06D6' && c <= '\u06ED') || c == '\u0640'
                    || c == '\u200C' || c == '\u200B' || c == '\u200D' || c == '\u200E' || c == '\u200F' || c == '\uFEFF'
                    || (c >= '\u202A' && c <= '\u202E') || (c >= '\u2066' && c <= '\u2069')) continue;
            if (Character.isLetterOrDigit(c)) { b.append(Character.toLowerCase(c)); space = false; }
            else if (!space) { b.append(' '); space = true; }
        }
        int n = b.length();
        if (n > 0 && b.charAt(n - 1) == ' ') b.setLength(n - 1);
        return b.toString();
    }

    private static String normOf(String title, String text) { return " " + searchKey(title) + " \n " + searchKey(text) + " "; }

    // ---------- helpers ----------
    File wordsFile(long id) { File d = new File(app.getFilesDir(), "words"); d.mkdirs(); return new File(d, id + ".json"); }
    File audioDir() { File d = new File(app.getFilesDir(), "audio"); d.mkdirs(); return d; }

    static String readFile(File f) {
        try (InputStream is = new FileInputStream(f)) {
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] b = new byte[1 << 16]; int n;
            while ((n = is.read(b)) > 0) bo.write(b, 0, n);
            return new String(bo.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) { return null; }
    }
    static boolean writeFile(File f, String s) {
        File tmp = new File(f.getPath() + ".part");
        try (OutputStream os = new FileOutputStream(tmp)) { os.write(s.getBytes(StandardCharsets.UTF_8)); }
        catch (Exception e) { return false; }
        return tmp.renameTo(f);
    }

    private static JSONObject row(Cursor c, boolean full) throws Exception {
        JSONObject o = new JSONObject();
        o.put("id", c.getLong(c.getColumnIndexOrThrow("id")));
        o.put("kind", c.getString(c.getColumnIndexOrThrow("kind")));
        o.put("title", c.getString(c.getColumnIndexOrThrow("title")));
        int fi = c.getColumnIndexOrThrow("folder");
        o.put("folder", c.isNull(fi) ? JSONObject.NULL : c.getLong(fi));
        o.put("created", c.getLong(c.getColumnIndexOrThrow("created")));
        o.put("updated", c.getLong(c.getColumnIndexOrThrow("updated")));
        o.put("dur", c.getDouble(c.getColumnIndexOrThrow("dur")));
        o.put("took", c.getDouble(c.getColumnIndexOrThrow("took")));
        String text = c.getString(c.getColumnIndexOrThrow("text"));
        String orig = c.getString(c.getColumnIndexOrThrow("original"));
        if (text == null) text = "";
        if (full) { o.put("text", text); o.put("original", orig == null ? JSONObject.NULL : orig); }
        else o.put("snip", text.length() > 240 ? text.substring(0, 240) : text);
        o.put("len", text.length());
        o.put("edited", orig != null && !orig.equals(text));
        String audio = c.getString(c.getColumnIndexOrThrow("audio"));
        o.put("hasAudio", audio != null && new File(audio).exists());
        o.put("hasWords", c.getInt(c.getColumnIndexOrThrow("has_words")) != 0);
        int di = c.getColumnIndexOrThrow("deleted_at");
        o.put("deletedAt", c.isNull(di) ? JSONObject.NULL : c.getLong(di));
        return o;
    }

    // ---------- items ----------
    synchronized long insertItem(String kind, String title, Long folder, double dur, double took, String text, String original,
                                 String audioPath, String wordsJson, long created) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues v = new ContentValues();
        long now = System.currentTimeMillis();
        v.put("kind", kind); v.put("title", title);
        if (folder != null && folderExists(folder)) v.put("folder", folder); else v.putNull("folder");
        v.put("created", created > 0 ? created : now); v.put("updated", now);
        v.put("dur", dur); v.put("took", took);
        v.put("text", text == null ? "" : text);
        if (original != null) v.put("original", original); else v.putNull("original");
        v.put("norm", normOf(title, text));
        if (audioPath != null) v.put("audio", audioPath); else v.putNull("audio");
        v.put("has_words", wordsJson != null && wordsJson.length() > 2 ? 1 : 0);
        long id = db.insert("items", null, v);
        if (id > 0 && wordsJson != null && wordsJson.length() > 2) writeFile(wordsFile(id), wordsJson);
        return id;
    }

    synchronized JSONObject getItem(long id) throws Exception {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT * FROM items WHERE id=?", new String[]{"" + id})) {
            if (!c.moveToFirst()) return null;
            JSONObject o = row(c, true);
            if (o.optBoolean("hasWords")) {
                String w = readFile(wordsFile(id));
                o.put("words", w == null ? new JSONArray() : new JSONArray(w));
            }
            return o;
        }
    }

    synchronized String audioPath(long id) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT audio FROM items WHERE id=?", new String[]{"" + id})) {
            return c.moveToFirst() ? c.getString(0) : null;
        }
    }

    /** filter: {q, folder (id | 'none' | null=all), sort: 'new'|'old'|'name', trash: bool, kind: 'note'|null, limit} */
    synchronized JSONArray list(JSONObject f) throws Exception {
        StringBuilder w = new StringBuilder();
        List<String> args = new ArrayList<>();
        w.append(f.optBoolean("trash") ? "deleted_at IS NOT NULL" : "deleted_at IS NULL");
        Object folder = f.opt("folder");
        if ("none".equals(folder)) w.append(" AND folder IS NULL");
        else if (folder instanceof Number) { w.append(" AND folder=?"); args.add("" + ((Number) folder).longValue()); }
        String kind = f.optString("kind", "");
        if (kind.equals("note")) w.append(" AND kind='note'");
        String q = searchKey(f.optString("q", ""));
        if (!q.isEmpty()) for (String t : q.split(" ")) {
            if (t.isEmpty()) continue;
            w.append(" AND instr(norm, ?) > 0");
            args.add(t);
        }
        String sort = f.optString("sort", "new");
        String order = f.optBoolean("trash") ? "deleted_at DESC" : sort.equals("old") ? "created ASC" : sort.equals("name") ? "title COLLATE NOCASE ASC, created DESC" : "created DESC";
        int limit = f.optInt("limit", 0);
        String sql = "SELECT * FROM items WHERE " + w + " ORDER BY " + order + (limit > 0 ? " LIMIT " + limit : "");
        JSONArray out = new JSONArray();
        boolean withText = !q.isEmpty();
        try (Cursor c = getReadableDatabase().rawQuery(sql, args.toArray(new String[0]))) {
            while (c.moveToNext()) {
                JSONObject o = row(c, false);
                if (withText) o.put("text", c.getString(c.getColumnIndexOrThrow("text")));
                out.put(o);
            }
        }
        return out;
    }

    synchronized JSONObject counts() throws Exception {
        JSONObject o = new JSONObject();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT COUNT(*), SUM(folder IS NULL), SUM(kind='note') FROM items WHERE deleted_at IS NULL", null)) {
            if (c.moveToFirst()) { o.put("all", c.getLong(0)); o.put("none", c.getLong(1)); o.put("notes", c.getLong(2)); }
        }
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM items WHERE deleted_at IS NOT NULL", null)) {
            if (c.moveToFirst()) o.put("trash", c.getLong(0));
        }
        return o;
    }

    /** fields: title, text, folder (id or null), original:'restore' */
    synchronized boolean update(long id, JSONObject fields) throws Exception {
        SQLiteDatabase db = getWritableDatabase();
        JSONObject cur = getItem(id);
        if (cur == null) return false;
        ContentValues v = new ContentValues();
        String title = cur.optString("title"), text = cur.optString("text");
        if (fields.has("title")) { title = fields.optString("title"); v.put("title", title); }
        if (fields.has("text")) { text = fields.optString("text"); v.put("text", text); }
        if ("restore".equals(fields.optString("original")) && !cur.isNull("original")) { text = cur.optString("original"); v.put("text", text); }
        if (fields.has("folder")) {
            Object fo = fields.opt("folder");
            if (fo instanceof Number && folderExists(((Number) fo).longValue())) v.put("folder", ((Number) fo).longValue()); else v.putNull("folder");
        }
        if (fields.has("title") || fields.has("text") || fields.has("original")) v.put("norm", normOf(title, text));
        v.put("updated", System.currentTimeMillis());
        return db.update("items", v, "id=?", new String[]{"" + id}) > 0;
    }

    synchronized void trash(long id) {
        ContentValues v = new ContentValues(); v.put("deleted_at", System.currentTimeMillis());
        getWritableDatabase().update("items", v, "id=?", new String[]{"" + id});
    }
    synchronized void restore(long id) {
        ContentValues v = new ContentValues(); v.putNull("deleted_at");
        getWritableDatabase().update("items", v, "id=?", new String[]{"" + id});
    }
    synchronized void deleteForever(long id) {
        String a = audioPath(id);
        if (a != null) new File(a).delete();
        wordsFile(id).delete();
        getWritableDatabase().delete("items", "id=?", new String[]{"" + id});
        getWritableDatabase().delete("meta", "k LIKE ?", new String[]{"ai:" + id + ":%"});   // cached AI results
    }
    synchronized int emptyTrash() {
        List<Long> ids = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT id FROM items WHERE deleted_at IS NOT NULL", null)) { while (c.moveToNext()) ids.add(c.getLong(0)); }
        for (long id : ids) deleteForever(id);
        return ids.size();
    }
    /** Deletes items that have been in the trash for 30 days, and orphaned audio copies. */
    synchronized int purge() {
        long cut = System.currentTimeMillis() - TRASH_MS;
        List<Long> ids = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT id FROM items WHERE deleted_at IS NOT NULL AND deleted_at < ?", new String[]{"" + cut})) {
            while (c.moveToNext()) ids.add(c.getLong(0));
        }
        for (long id : ids) deleteForever(id);
        // audio files no item points at (e.g. an import that was interrupted), older than a day
        java.util.HashSet<String> keep = new java.util.HashSet<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT audio FROM items WHERE audio IS NOT NULL", null)) { while (c.moveToNext()) keep.add(c.getString(0)); }
        File[] fs = audioDir().listFiles();
        if (fs != null) for (File f : fs) {
            if (!keep.contains(f.getPath()) && f.lastModified() < System.currentTimeMillis() - 24 * 3600 * 1000L
                    && !f.getName().startsWith("rec-live")) f.delete();
        }
        return ids.size();
    }

    // ---------- folders ----------
    synchronized boolean folderExists(long id) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT 1 FROM folders WHERE id=?", new String[]{"" + id})) { return c.moveToFirst(); }
    }
    synchronized JSONArray folders() throws Exception {
        JSONArray out = new JSONArray();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT f.id, f.name, f.color, f.emoji, f.created," +
                " (SELECT COUNT(*) FROM items i WHERE i.folder=f.id AND i.deleted_at IS NULL)," +
                " (SELECT MAX(created) FROM items i WHERE i.folder=f.id AND i.deleted_at IS NULL)" +
                " FROM folders f ORDER BY f.sort, f.name COLLATE NOCASE", null)) {
            while (c.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("id", c.getLong(0)); o.put("name", c.getString(1)); o.put("color", c.getString(2));
                o.put("emoji", c.getString(3)); o.put("created", c.getLong(4)); o.put("count", c.getLong(5));
                o.put("last", c.isNull(6) ? 0 : c.getLong(6));
                out.put(o);
            }
        }
        return out;
    }
    synchronized long saveFolder(JSONObject f) {
        ContentValues v = new ContentValues();
        v.put("name", f.optString("name", "پوشه").trim());
        v.put("color", f.optString("color", "#6d4aff"));
        v.put("emoji", f.optString("emoji", "📁"));
        long id = f.optLong("id", 0);
        SQLiteDatabase db = getWritableDatabase();
        if (id > 0) { db.update("folders", v, "id=?", new String[]{"" + id}); return id; }
        v.put("created", System.currentTimeMillis());
        return db.insert("folders", null, v);
    }
    /** Items of a deleted folder go back to "no folder" (they are not deleted). */
    synchronized void deleteFolder(long id) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues v = new ContentValues(); v.putNull("folder");
        db.update("items", v, "folder=?", new String[]{"" + id});
        db.delete("folders", "id=?", new String[]{"" + id});
    }

    // ---------- meta ----------
    synchronized String meta(String k) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT v FROM meta WHERE k=?", new String[]{k})) { return c.moveToFirst() ? c.getString(0) : null; }
    }
    synchronized void setMeta(String k, String v) {
        ContentValues cv = new ContentValues(); cv.put("k", k); cv.put("v", v);
        getWritableDatabase().insertWithOnConflict("meta", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    /** One-time import of the v1 history (localStorage 'history.v1': [{id,name,dur,t,took,text}]). */
    synchronized int migrateV1(JSONArray hist) throws Exception {
        if ("1".equals(meta("v1_migrated"))) return 0;
        SQLiteDatabase db = getWritableDatabase();
        int n = 0;
        db.beginTransaction();
        try {
            for (int i = hist.length() - 1; i >= 0; i--) {      // oldest first, so ids follow time
                JSONObject h = hist.optJSONObject(i);
                if (h == null) continue;
                String text = h.optString("text", "");
                insertItem("v1", h.optString("name", "فایل صوتی"), null, h.optDouble("dur", 0), h.optDouble("took", 0),
                        text, text, null, null, h.optLong("t", System.currentTimeMillis()));
                n++;
            }
            setMeta("v1_migrated", "1");
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
        return n;
    }
}
