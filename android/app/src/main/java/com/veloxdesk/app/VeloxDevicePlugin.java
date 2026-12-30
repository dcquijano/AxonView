package com.veloxdesk.app;

import android.os.Build;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.ActivityCallback;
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
