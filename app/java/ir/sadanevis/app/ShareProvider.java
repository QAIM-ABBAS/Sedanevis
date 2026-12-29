// صدانویس — GPL-3.0-or-later. Read-only provider for sharing exported files (cache/export/*) with other apps.
package ir.sadanevis.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

public class ShareProvider extends ContentProvider {
    static final String AUTH = "ir.sadanevis.app.share";

    static Uri uriFor(File f) { return Uri.parse("content://" + AUTH + "/" + Uri.encode(f.getName())); }

    private File fileFor(Uri u) throws FileNotFoundException {
        String n = u.getLastPathSegment();
        if (n == null || n.contains("/") || n.startsWith(".")) throw new FileNotFoundException();
        File f = new File(new File(getContext().getCacheDir(), "export"), n);
        if (!f.exists()) throw new FileNotFoundException(n);
        return f;
    }

    @Override public boolean onCreate() { return true; }

    @Override public Cursor query(Uri uri, String[] proj, String sel, String[] args, String sort) {
        try {
            File f = fileFor(uri);
            if (proj == null) proj = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
            MatrixCursor c = new MatrixCursor(proj);
            Object[] row = new Object[proj.length];
            for (int i = 0; i < proj.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(proj[i])) row[i] = f.getName();
                else if (OpenableColumns.SIZE.equals(proj[i])) row[i] = f.length();
            }
            c.addRow(row);
            return c;
        } catch (Exception e) { return null; }
    }

    @Override public String getType(Uri uri) { return MainActivity.mimeOf(uri.getLastPathSegment()); }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
