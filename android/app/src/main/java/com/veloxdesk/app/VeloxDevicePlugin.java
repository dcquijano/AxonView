package com.veloxdesk.app;

import android.os.Build;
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
