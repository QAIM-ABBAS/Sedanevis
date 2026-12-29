// صدانویس — GPL-3.0-or-later. In-app recording (e.g. a class) as a microphone foreground service, so it keeps
// recording with the screen off. AAC/M4A via MediaRecorder; the file is then transcribed like an imported one.
package ir.sadanevis.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import java.io.File;

public class RecordService extends Service {
    static final String ACT_START = "ir.sadanevis.app.REC_START", ACT_PAUSE = "ir.sadanevis.app.REC_PAUSE",
            ACT_RESUME = "ir.sadanevis.app.REC_RESUME", ACT_STOP = "ir.sadanevis.app.REC_STOP", ACT_CANCEL = "ir.sadanevis.app.REC_CANCEL";
    static final String CH = "rec";
    static final int NID = 7;

    interface Listener { void onRecordingFinished(File f, double seconds); void onRecordingError(String msg); }

    // state shared with the activity (same process)
    static volatile String state = "idle";            // idle | recording | paused
    static volatile long startedAt, accumulated;     // elapsed = accumulated + (now - startedAt) while recording
    static volatile File file;
    static volatile Listener listener;
    private static MediaRecorder rec;

    private PowerManager.WakeLock wake;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() { @Override public void run() { if (!"idle".equals(state)) { notifyNow(); h.postDelayed(this, 1000); } } };

    static long elapsedMs() {
        long a = accumulated;
        if ("recording".equals(state)) a += SystemClock.elapsedRealtime() - startedAt;
        return a;
    }
    /** 0..1 since the last call (MediaRecorder.getMaxAmplitude resets on read). */
    static synchronized float level() {
        MediaRecorder r = rec;
        if (r == null || !"recording".equals(state)) return 0f;
        try {
            int a = r.getMaxAmplitude();
            if (a <= 0) return 0f;
            double db = 20 * Math.log10(a / 32767.0);       // -inf..0
            return (float) Math.max(0, Math.min(1, (db + 50) / 50));
        } catch (Exception e) { return 0f; }
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent in, int flags, int id) {
        String a = in == null ? null : in.getAction();
        if (a == null) { if ("idle".equals(state)) stopSelf(); return START_NOT_STICKY; }
        switch (a) {
            case ACT_START: start(); break;
            case ACT_PAUSE: pause(); break;
            case ACT_RESUME: resume(); break;
            case ACT_STOP: finish(true); break;
            case ACT_CANCEL: finish(false); break;
        }
        return START_NOT_STICKY;
    }

    private void goForeground() {
        Notification n = build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        else startForeground(NID, n);
    }

    private synchronized void start() {
        if (!"idle".equals(state)) { goForeground(); return; }
        try {
            goForeground();
        } catch (Exception e) {      // e.g. Android 14 refuses a mic FGS without the permission
            report("شروع ضبط ممکن نشد (" + e.getClass().getSimpleName() + ")");
            stopSelf();
            return;
        }
        File dir = new File(getFilesDir(), "audio"); dir.mkdirs();
        File f = new File(dir, "rec-live-" + System.currentTimeMillis() + ".m4a");
        MediaRecorder r = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(this) : new MediaRecorder();
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC);
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            r.setAudioChannels(1);
            r.setAudioSamplingRate(32000);
            r.setAudioEncodingBitRate(64000);
            r.setOutputFile(f.getPath());
            r.prepare();
            r.start();
        } catch (Exception e) {
            try { r.release(); } catch (Exception ignored) {}
            f.delete();
            report("میکروفون در دسترس نیست");
            stopForegroundCompat();
            stopSelf();
            return;
        }
        rec = r; file = f;
        accumulated = 0; startedAt = SystemClock.elapsedRealtime(); state = "recording";
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sadanevis:rec");
        wake.acquire(6 * 3600 * 1000L);
        h.removeCallbacks(tick); h.post(tick);
    }

    private synchronized void pause() {
        if (!"recording".equals(state) || rec == null) return;
        try { rec.pause(); } catch (Exception e) { return; }
        accumulated += SystemClock.elapsedRealtime() - startedAt; state = "paused"; notifyNow();
    }
    private synchronized void resume() {
        if (!"paused".equals(state) || rec == null) return;
        try { rec.resume(); } catch (Exception e) { return; }
        startedAt = SystemClock.elapsedRealtime(); state = "recording"; notifyNow();
    }

    private synchronized void finish(boolean keep) {
        if ("idle".equals(state)) { stopForegroundCompat(); stopSelf(); return; }
        double secs = elapsedMs() / 1000.0;
        MediaRecorder r = rec; rec = null;
        boolean ok = true;
        try { if (r != null) r.stop(); } catch (Exception e) { ok = false; }   // stop() throws when nothing was recorded
        try { if (r != null) r.release(); } catch (Exception ignored) {}
        File f = file; file = null; state = "idle"; accumulated = 0;
        if (wake != null && wake.isHeld()) wake.release();
        h.removeCallbacks(tick);
        stopForegroundCompat();
        stopSelf();
        if (!keep || !ok || f == null || f.length() < 1024) {
            if (f != null) f.delete();
            if (keep) report("صدایی ضبط نشد");
            return;
        }
        Listener l = listener;
        if (l != null) l.onRecordingFinished(f, secs);
        else getSharedPreferences("sn", MODE_PRIVATE).edit().putString("pendingRec", f.getPath()).putFloat("pendingRecSec", (float) secs).apply();
    }

    private void report(String m) { Listener l = listener; if (l != null) l.onRecordingError(m); }

    @SuppressWarnings("deprecation")
    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
    }

    private void notifyNow() {
        if ("idle".equals(state)) return;
        try { ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NID, build()); } catch (Exception ignored) {}
    }

    private PendingIntent svc(String action, int req) {
        Intent i = new Intent(this, RecordService.class).setAction(action);
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getService(this, req, i, fl);
    }

    @SuppressWarnings("deprecation")
    private Notification build() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            if (nm.getNotificationChannel(CH) == null) {
                NotificationChannel ch = new NotificationChannel(CH, "ضبط صدا", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            b = new Notification.Builder(this, CH);
        } else {
            b = new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        }
        long s = elapsedMs() / 1000;
        String t = fa(String.format(java.util.Locale.US, "%02d:%02d", s / 60, s % 60));
        if (s >= 3600) t = fa(String.format(java.util.Locale.US, "%d:%02d:%02d", s / 3600, (s / 60) % 60, s % 60));
        boolean paused = "paused".equals(state);
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), fl);
        b.setSmallIcon(R.drawable.ic_stat_mic).setColor(0xFF2F4B66)
                .setContentTitle(paused ? "ضبط متوقف موقت" : "صدانویس در حال ضبط")
                .setContentText(t + " · برای تبدیل به متن «پایان» را بزنید")
                .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                .setContentIntent(open)
                .addAction(new Notification.Action.Builder(null, paused ? "ادامه" : "توقف موقت", svc(paused ? ACT_RESUME : ACT_PAUSE, 1)).build())
                .addAction(new Notification.Action.Builder(null, "پایان و تبدیل", svc(ACT_STOP, 2)).build());
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    static String fa(String s) {
        StringBuilder b = new StringBuilder();
        for (char c : s.toCharArray()) b.append(c >= '0' && c <= '9' ? (char) ('\u06F0' + (c - '0')) : c);
        return b.toString();
    }

    @Override public void onDestroy() {
        h.removeCallbacks(tick);
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }
}
