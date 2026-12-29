// صدانویس — GPL-3.0-or-later. Daily job: empties trash items older than 30 days (also run on every app start).
package ir.sadanevis.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

public class PurgeJob extends JobService {
    static final int ID = 1405;

    static void schedule(Context c) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null || js.getPendingJob(ID) != null) return;
            js.schedule(new JobInfo.Builder(ID, new ComponentName(c, PurgeJob.class))
                    .setPeriodic(24L * 3600 * 1000).setRequiresDeviceIdle(false).setPersisted(false).build());
        } catch (Exception ignored) {}
    }

    @Override public boolean onStartJob(final JobParameters p) {
        new Thread(() -> {
            try { Db.get(this).purge(); } catch (Exception ignored) {}
            jobFinished(p, false);
        }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters p) { return false; }
}
