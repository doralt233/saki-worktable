package edu.campusflow.app;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;

@CapacitorPlugin(name = "ReminderPlan")
public class ReminderPlugin extends Plugin {
    @PluginMethod public void sync(PluginCall call) {
        Context c = getContext().getApplicationContext();
        JSONArray events = call.getArray("events");
        boolean test = call.getBoolean("test", false);
        ReminderReceiver.worker.execute(() -> {
            try {
                JSObject result = new JSObject();
                result.put("next", ReminderReceiver.refresh(c, events, test));
                call.resolve(result);
            } catch (Exception error) { call.reject("后台提醒保存失败", error); }
        });
    }

    @PluginMethod public void status(PluginCall call) {
        Context c = getContext().getApplicationContext();
        ReminderReceiver.worker.execute(() -> {
            try {
                JSObject result = new JSObject();
                result.put("next", ReminderReceiver.next(c));
                result.put("channelEnabled", ReminderReceiver.channelEnabled(c));
                result.put("unrestricted", Build.VERSION.SDK_INT < 23 ||
                    c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()));
                result.put("restricted", Build.VERSION.SDK_INT >= 28 &&
                    c.getSystemService(ActivityManager.class).isBackgroundRestricted());
                call.resolve(result);
            } catch (Exception error) { call.reject("无法读取后台状态", error); }
        });
    }

    @PluginMethod public void settings(PluginCall call) {
        Context c = getContext();
        String page = call.getString("page", "app");
        Intent detail = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName()));
        Intent intent = detail;
        if ("battery".equals(page) && Build.VERSION.SDK_INT >= 23) {
            intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        } else if ("channel".equals(page) && Build.VERSION.SDK_INT >= 26) {
            intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, MainActivity.REMINDER_CHANNEL_ID);
        }
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            try { getActivity().startActivity(detail); call.resolve(); }
            catch (Exception ignored) { call.reject("请从手机设置打开应用管理"); }
        }
    }
}
