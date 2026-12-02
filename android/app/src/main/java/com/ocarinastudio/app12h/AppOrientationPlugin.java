package com.ocarinastudio.app12h;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native Android orientation controller that works EVEN WHEN the user has
 * Android system auto-rotation disabled (uses ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR /
 * SENSOR_LANDSCAPE / SENSOR_PORTRAIT).
 */
@CapacitorPlugin(name = "AppOrientation")
public class AppOrientationPlugin extends Plugin {

    @PluginMethod
    public void setMode(PluginCall call) {
        String mode = call.getString("mode", "sensor");
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            if ("landscape".equals(mode)) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            } else if ("portrait".equals(mode)) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
            } else {
                // FULL_SENSOR rotates physically in all directions even if system auto-rotate is OFF
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
            }
            JSObject ret = new JSObject();
            ret.put("mode", mode);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void toggle(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            int current = activity.getResources().getConfiguration().orientation;
            String nextMode;
            if (current == Configuration.ORIENTATION_LANDSCAPE) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                nextMode = "portrait";
            } else {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                nextMode = "landscape";
            }
            JSObject ret = new JSObject();
            ret.put("mode", nextMode);
            call.resolve(ret);
        });
    }
}

