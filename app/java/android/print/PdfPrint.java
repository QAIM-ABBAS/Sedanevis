// صدانویس — GPL-3.0-or-later. Writes a WebView's print output straight to a PDF file, without the print dialog.
// Lives in android.print because the callback constructors are hidden in the SDK stubs (public at runtime).
// Callers must catch Throwable and fall back to the system print dialog if a future Android blocks this.
package android.print;

import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import java.io.File;

public final class PdfPrint {
    public interface Done { void done(boolean ok, String error); }

    private PdfPrint() {}

    public static void print(final PrintDocumentAdapter adapter, final PrintAttributes attrs, final File out, final Done cb) {
        adapter.onStart();
        adapter.onLayout(null, attrs, null, new PrintDocumentAdapter.LayoutResultCallback() {
            @Override public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                final ParcelFileDescriptor pfd;
                try {
                    pfd = ParcelFileDescriptor.open(out, ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE | ParcelFileDescriptor.MODE_READ_WRITE);
                } catch (Exception e) { adapter.onFinish(); cb.done(false, "open: " + e); return; }
                adapter.onWrite(new PageRange[]{PageRange.ALL_PAGES}, pfd, new CancellationSignal(), new PrintDocumentAdapter.WriteResultCallback() {
                    @Override public void onWriteFinished(PageRange[] pages) { close(pfd); adapter.onFinish(); cb.done(out.length() > 0, null); }
                    @Override public void onWriteFailed(CharSequence error) { close(pfd); adapter.onFinish(); cb.done(false, String.valueOf(error)); }
                    @Override public void onWriteCancelled() { close(pfd); adapter.onFinish(); cb.done(false, "cancelled"); }
                });
            }
            @Override public void onLayoutFailed(CharSequence error) { adapter.onFinish(); cb.done(false, String.valueOf(error)); }
            @Override public void onLayoutCancelled() { adapter.onFinish(); cb.done(false, "cancelled"); }
        }, null);
    }

    private static void close(ParcelFileDescriptor p) { try { p.close(); } catch (Exception ignored) {} }
}
