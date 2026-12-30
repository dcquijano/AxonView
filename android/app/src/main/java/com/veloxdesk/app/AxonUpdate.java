package com.veloxdesk.app;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

/** Only accepts a newer signed AxonView release. No arbitrary URL or path from the WebView. */
final class AxonUpdate {
    private final String version;
    private final String digest;
    private final int size;
    private final File apk;
    private final Context context;

    AxonUpdate(Context context, String version, String digest, int size) {
        if (version == null || !version.matches("[0-9]+[.][0-9]+[.][0-9]+") ||
                digest == null || !digest.matches("sha256:[0-9a-f]{64}") ||
                size <= 0 || size > 100 * 1024 * 1024) {
            throw new IllegalArgumentException("Invalid update metadata");
        }
        this.context = context;
        this.version = version;
        this.digest = digest;
        this.size = size;
        this.apk = new File(context.getCacheDir(), "axonview-update.apk");
    }

    private void download(File target) throws IOException {
        URL url = new URL("https://github.com/dcquijano/AxonView/releases/download/v"
                + version + "/AxonView-" + version + ".apk");
        for (int i = 0; i < 4; i++) {
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                    (url.getPort() != -1 && url.getPort() != 443) ||
                    !("github.com".equals(url.getHost()) || "release-assets.githubusercontent.com".equals(url.getHost()))) {
                throw new IOException("Unexpected update host");
            }
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            try {
                int code = connection.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    url = new URL(url, connection.getHeaderField("Location"));
                    continue;
                }
                if (code != 200) throw new IOException("Update unavailable");
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                    byte[] buffer = new byte[32768];
                    int total = 0;
                    for (int count; (count = in.read(buffer)) != -1;) {
                        total += count;
                        if (total > size || Thread.currentThread().isInterrupted()) throw new IOException("Transfer stopped");
                        out.write(buffer, 0, count);
                    }
                    if (total != size) throw new IOException("Incomplete update");
                }
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Too many redirects");
    }

    @SuppressWarnings("deprecation") // GET_SIGNATURES and versionCode also work on API 26 and 27.
    private boolean valid(File file) throws Exception {
        if (!file.isFile() || file.length() != size) return false;
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[32768];
            for (int count; (count = in.read(buffer)) != -1;) sha.update(buffer, 0, count);
        }
        StringBuilder hex = new StringBuilder("sha256:");
        for (byte b : sha.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        if (!digest.contentEquals(hex)) return false;
        PackageManager pm = context.getPackageManager();
        PackageInfo installed = pm.getPackageInfo(context.getPackageName(), PackageManager.GET_SIGNATURES);
        PackageInfo next = pm.getPackageArchiveInfo(file.getAbsolutePath(), PackageManager.GET_SIGNATURES);
        return next != null && installed.packageName.equals(next.packageName)
                && version.equals(next.versionName) && next.versionCode > installed.versionCode
                && installed.signatures != null && installed.signatures.length > 0
                && Arrays.equals(installed.signatures, next.signatures);
    }

    boolean prepare(boolean automatic) throws Exception {
        if (valid(apk)) return true;
        if (automatic && context.getSystemService(ConnectivityManager.class).isActiveNetworkMetered()) return false;
        File temp = new File(context.getCacheDir(), "axonview-pending.apk");
        try {
            download(temp);
            if (!valid(temp) || !temp.renameTo(apk)) throw new IOException("Update verification failed");
            return true;
        } finally {
            temp.delete();
        }
    }

    File verifiedFile() throws Exception {
        if (!valid(apk)) throw new IOException("Recheck the update");
        return apk;
    }
}
