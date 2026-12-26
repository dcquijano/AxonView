package com.veloxdesk.app;

import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(name = "VeloxDevice")
public class VeloxDevicePlugin extends Plugin {

    @PluginMethod
    public void getNetworkInfo(PluginCall call) {
        String primaryIp = "";
        List<JSObject> found = new ArrayList<>();

        try {
            for (NetworkInterface nif : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (nif.isLoopback() || !nif.isUp()) continue;
                String ifaceName = nif.getName() != null ? nif.getName() : "";

                for (InetAddress addr : Collections.list(nif.getInetAddresses())) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress() && !addr.isLinkLocalAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip == null) continue;
                        boolean isPrivate =
                            ip.startsWith("192.168.") ||
                            ip.startsWith("10.") ||
                            ip.matches("^172\\.(1[6-9]|2\\d|3[0-1])\\..*");

                        JSObject item = new JSObject();
                        item.put("interface", ifaceName);
                        item.put("address", ip);
                        item.put("isPrivate", isPrivate);
                        found.add(item);

                        if (primaryIp.isEmpty() || (isPrivate && ifaceName.toLowerCase().startsWith("wlan"))) {
                            primaryIp = ip;
                        }
                    }
                }
            }
        } catch (Exception e) {
            // Return empty IP gracefully if network interfaces are unavailable
        }

        JSArray addresses = new JSArray();
        for (JSObject item : found) {
            addresses.put(item);
        }

        JSObject ret = new JSObject();
        ret.put("primaryIp", primaryIp);
        ret.put("deviceName", Build.MODEL != null && !Build.MODEL.isEmpty() ? Build.MODEL : "Android Device");
        ret.put("addresses", addresses);
        call.resolve(ret);
    }
}
