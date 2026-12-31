package com.veloxdesk.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.os.Build;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.os.StatFs;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowManager;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.ActivityCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "VeloxDevice",
    permissions = @Permission(alias = "lan", strings = { "android.permission.ACCESS_LOCAL_NETWORK" })
)
public class VeloxDevicePlugin extends Plugin {
    private final ExecutorService updates = Executors.newSingleThreadExecutor();
    // Received files are appended in order on a single background thread.
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private final Map<String, File> incoming = new ConcurrentHashMap<>();

    private AxonUpdate update(PluginCall call) {
        return new AxonUpdate(getContext(), call.getString("version"), call.getString("digest"), call.getInt("size", 0));
    }

    @PluginMethod
    public void prepareUpdate(PluginCall call) {
        updates.execute(() -> {
            try {
                boolean ready = update(call).prepare(call.getBoolean("automatic", true));
                JSObject result = new JSObject();
                result.put("ready", ready);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Could not fetch or verify the signed AxonView update. Check the connection and try again.");
            }
        });
    }

    @PluginMethod
    public void installUpdate(PluginCall call) {
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            try {
                startActivityForResult(call, settings, "installPermissionResult");
            } catch (RuntimeException e) {
                call.reject("Allow AxonView to install apps in Android settings and try again.");
            }
            return;
        }
        openInstaller(call);
    }

    @ActivityCallback
    private void installPermissionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (getContext().getPackageManager().canRequestPackageInstalls()) openInstaller(call);
        else call.reject("Installation cancelled. Android requires approval to install AxonView updates.");
    }

    private void openInstaller(PluginCall call) {
        updates.execute(() -> {
            try {
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider",
                        update(call).verifiedFile());
                Intent install = new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(install);
                        call.resolve();
                    } catch (RuntimeException e) {
                        call.reject("Android could not open the installer.");
                    }
                });
            } catch (Exception e) {
                call.reject("The update could not be verified. Check for updates again.");
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        updates.shutdownNow();
        files.shutdownNow();
        for (File part : incoming.values()) part.delete();
        incoming.clear();
    }

    /* Short haptic pulse confirming a phone tap or click on the remote PC. */
    @PluginMethod
    public void haptic(PluginCall call) {
        String style = call.getString("style", "light");
        getActivity().runOnUiThread(() -> {
            View view = getBridge().getWebView();
            int effect = "heavy".equals(style) ? HapticFeedbackConstants.LONG_PRESS
                    : "medium".equals(style) ? HapticFeedbackConstants.CONTEXT_CLICK
                    : HapticFeedbackConstants.VIRTUAL_KEY;
            view.performHapticFeedback(effect);
            call.resolve();
        });
    }

    /* Keep the screen on during an active remote session. */
    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getActivity().runOnUiThread(() -> {
            if (enabled) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    /* Receive files from the PC: begin, append base64 chunks, then publish to Downloads. */
    private static String safeName(String raw) {
        String name = raw == null ? "" : raw.replace('\\', '/');
        int slash = name.lastIndexOf('/');
        if (slash >= 0) name = name.substring(slash + 1);
        name = name.replaceAll("[<>:\"|?*\\x00-\\x1f]", "_").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) name = "file";
        return name.length() > 180 ? name.substring(0, 180) : name;
    }

    private static String mimeFor(String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot >= 0 ? name.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    private static final long STORAGE_HEADROOM_BYTES = 64L * 1024L * 1024L;

    private long availableBytesFor(File dir) {
        File target = dir != null ? dir : getContext().getCacheDir();
        if (!target.exists()) target = target.getParentFile();
        if (target == null) target = getContext().getCacheDir();
        StatFs stat = new StatFs(target.getAbsolutePath());
        return stat.getAvailableBytes();
    }

    private boolean hasStorageFor(long size) {
        long needed = Math.max(0L, size) + STORAGE_HEADROOM_BYTES;
        File cacheDir = getContext().getCacheDir();
        if (availableBytesFor(cacheDir) < needed) return false;
        if (Build.VERSION.SDK_INT >= 29) {
            File ext = Environment.getExternalStorageDirectory();
            if (availableBytesFor(ext) < needed) return false;
        } else {
            File ext = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (ext != null && availableBytesFor(ext) < needed) return false;
        }
        return true;
    }

    @PluginMethod
    public void checkStorage(PluginCall call) {
        long size = Math.max(0L, Math.round(call.getDouble("size", 0.0)));
        files.execute(() -> {
            try {
                long available = availableBytesFor(getContext().getCacheDir());
                boolean ok = hasStorageFor(size);
                JSObject result = new JSObject();
                result.put("ok", ok);
                result.put("availableBytes", available);
                if (!ok) result.put("reason", "Not enough free storage on this phone.");
                call.resolve(result);
            } catch (Exception e) {
                JSObject result = new JSObject();
                result.put("ok", true);
                call.resolve(result);
            }
        });
    }

    private static boolean validResumeKey(String raw) {
        return raw != null && raw.matches("^[A-Za-z0-9_-]{8,80}$");
    }

    @PluginMethod
    public void downloadBegin(PluginCall call) {
        long size = Math.max(0L, Math.round(call.getDouble("size", 0.0)));
        String resumeKey = call.getString("resumeKey", "");
        files.execute(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "incoming");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("mkdir");
                String token = validResumeKey(resumeKey) ? resumeKey : UUID.randomUUID().toString();
                File part = new File(dir, token + ".part");
                long offset = part.exists() && part.length() > 0 && part.length() < size ? part.length() : 0L;
                if (!hasStorageFor(Math.max(0L, size - offset))) {
                    call.reject("Not enough free storage on this phone.");
                    return;
                }
                if (offset == 0L) new FileOutputStream(part).close();
                incoming.put(token, part);
                JSObject result = new JSObject();
                result.put("token", token);
                result.put("offset", offset);
                call.resolve(result);
            } catch (IOException e) {
                call.reject("This phone could not prepare storage for the incoming file.");
            }
        });
    }

    @PluginMethod
    public void downloadAppend(PluginCall call) {
        String token = call.getString("token", "");
        String data = call.getString("data");
        files.execute(() -> {
            File part = incoming.get(token);
            if (part == null || data == null) {
                call.reject("The incoming file transfer was cancelled.");
                return;
            }
            try (FileOutputStream out = new FileOutputStream(part, true)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not write the incoming file. Check free storage.");
            }
        });
    }

    @PluginMethod
    public void downloadFinish(PluginCall call) {
        String token = call.getString("token", "");
        String name = safeName(call.getString("name"));
        files.execute(() -> {
            File part = incoming.remove(token);
            if (part == null) {
                call.reject("The incoming file transfer was cancelled.");
                return;
            }
            try {
                JSObject result = new JSObject();
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver resolver = getContext().getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeFor(name));
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/AxonView");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new IOException("insert");
                    try (InputStream in = new FileInputStream(part); OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) throw new IOException("open");
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                    } catch (IOException e) {
                        resolver.delete(uri, null, null);
                        throw e;
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    result.put("uri", uri.toString());
                    result.put("location", "Downloads/AxonView");
                } else {
                    File dir = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "AxonView");
                    if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("mkdir");
                    File target = new File(dir, name);
                    for (int i = 1; target.exists() && i < 1000; i++) {
                        int dot = name.lastIndexOf('.');
                        String stem = dot > 0 ? name.substring(0, dot) : name;
                        String ext = dot > 0 ? name.substring(dot) : "";
                        target = new File(dir, stem + " (" + i + ")" + ext);
                    }
                    try (InputStream in = new FileInputStream(part); OutputStream out = new FileOutputStream(target)) {
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                    }
                    Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", target);
                    result.put("uri", uri.toString());
                    result.put("location", "AxonView app storage");
                }
                part.delete();
                call.resolve(result);
            } catch (Exception e) {
                part.delete();
                call.reject("Could not save the file to Downloads. Check free storage.");
            }
        });
    }

    @PluginMethod
    public void downloadAbort(PluginCall call) {
        String token = call.getString("token", "");
        boolean keepPartial = Boolean.TRUE.equals(call.getBoolean("keepPartial", false));
        files.execute(() -> {
            File part = incoming.remove(token);
            if (part != null && !keepPartial) part.delete();
            call.resolve();
        });
    }

    @PluginMethod
    public void downloadClearPartials(PluginCall call) {
        files.execute(() -> {
            int removed = 0;
            File dir = new File(getContext().getCacheDir(), "incoming");
            File[] items = dir.listFiles();
            if (items != null) {
                for (File f : items) {
                    if (f.getName().endsWith(".part") && !incoming.containsValue(f) && f.delete()) removed++;
                }
            }
            JSObject result = new JSObject();
            result.put("count", removed);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void openDownload(PluginCall call) {
        String raw = call.getString("uri", "");
        Uri uri = Uri.parse(raw);
        if (!"content".equals(uri.getScheme())) {
            call.reject("This file cannot be opened.");
            return;
        }
        String type = getContext().getContentResolver().getType(uri);
        Intent view = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, type != null ? type : "*/*")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(Intent.createChooser(view, "Open with"));
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("No app on this phone can open this file.");
            }
        });
    }

    @PluginMethod
    public void requestLanAccess(PluginCall call) {
        if (Build.VERSION.SDK_INT < 37 || getPermissionState("lan") == PermissionState.GRANTED) {
            call.resolve();
            return;
        }
        requestPermissionForAlias("lan", call, "lanPermissionResult");
    }

    @PermissionCallback
    private void lanPermissionResult(PluginCall call) {
        if (getPermissionState("lan") == PermissionState.GRANTED) {
            call.resolve();
        } else {
            call.reject("Allow local network access in Android settings to use LAN, or connect with the Internet ID.");
        }
    }
}
