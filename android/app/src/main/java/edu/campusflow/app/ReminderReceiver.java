package edu.campusflow.app;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The WebView supplies a plan. Android can advance it without launching the UI. */
public final class ReminderReceiver extends BroadcastReceiver {
    static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static final int WINDOW = 4;
    private static final long GRACE = 30 * 60_000L;

    private static SharedPreferences store(Context c) {
        return c.getSharedPreferences("reminder_plan_v1", Context.MODE_PRIVATE);
    }

    @Override public void onReceive(Context c, Intent intent) {
        PendingResult pending = goAsync();
        worker.execute(() -> {
            try { refresh(c, null, false); }
            catch (Exception e) { Log.e("Reminders", "Cannot restore alarm plan", e); }
            finally { pending.finish(); }
        });
    }

    static boolean channelEnabled(Context c) {
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        android.app.NotificationChannel channel = manager.getNotificationChannel(MainActivity.REMINDER_CHANNEL_ID);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private static void publish(Context c, JSONObject row) throws Exception {
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        String body = row.getString("body");
        NotificationCompat.Builder builder = new NotificationCompat.Builder(c, MainActivity.REMINDER_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_reminder).setContentTitle(row.getString("title"))
            .setContentText(body).setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(tap).setAutoCancel(true).setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setWhen(row.getLong("at"));
        if (Build.VERSION.SDK_INT < 26) builder.setDefaults(NotificationCompat.DEFAULT_ALL);
        NotificationManager manager = (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        manager.notify(row.getString("id"), 1, builder.build());
    }

    private static void arm(Context c, int slot, long at, boolean exact) {
        AlarmManager alarms = (AlarmManager)c.getSystemService(Context.ALARM_SERVICE);
        Intent intent = new Intent(c, ReminderReceiver.class);
        PendingIntent alarm = PendingIntent.getBroadcast(c, slot, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        if (at == 0) {
            alarms.cancel(alarm);
            return;
        }
        if (Build.VERSION.SDK_INT < 23) {
            alarms.setExact(AlarmManager.RTC_WAKEUP, at, alarm);
            return;
        }
        if (exact && (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms())) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
                return;
            } catch (SecurityException ignored) { /* permission changed during scheduling */ }
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
    }

    // All calls are serialized, including broadcasts arriving during a save.
    static long refresh(Context c, JSONArray replacement, boolean test) throws Exception {
        SharedPreferences prefs = store(c);
        long now = System.currentTimeMillis();
        long testAt = test ? now + 60_000L : prefs.getLong("test", 0);
        JSONArray old = new JSONArray(prefs.getString("plan", "[]"));
        JSONArray future = new JSONArray();
        long[] times = new long[WINDOW];
        int count = 0;
        boolean enabled = channelEnabled(c);
        // Drain alarms that became due just before a foreground refresh.
        for (int i = 0; i < old.length(); i++) {
            JSONObject row = old.getJSONObject(i);
            long at = row.getLong("at");
            if (at > now) break;
            if (enabled && now - at <= GRACE) publish(c, row);
        }
        if (testAt > 0 && testAt <= now) {
            if (enabled && now - testAt <= GRACE) publish(c, new JSONObject().put("id","test")
                .put("at",testAt).put("title","后台提醒测试").put("body","小祥工作表已通过系统闹钟发送这条提醒。"));
            testAt = 0;
        }
        JSONArray source = replacement != null ? replacement : old;
        for (int i = 0; i < source.length(); i++) {
            JSONObject row = source.getJSONObject(i);
            long at = row.getLong("at");
            if (at <= now) continue;
            future.put(row);
            if (count < WINDOW && (count == 0 || times[count-1] != at)) times[count++] = at;
        }
        String json = future.toString();
        if (!prefs.edit().putString("plan",json).putLong("test",testAt).commit())
            throw new java.io.IOException("无法保存提醒计划");
        // Replace each slot in place. A separate inexact alarm survives loss of exact permission.
        for (int i = 0; i < WINDOW; i++) arm(c, i, times[i], true);
        arm(c, WINDOW, testAt, true);
        long first = times[0];
        if (testAt != 0 && (first == 0 || testAt < first)) first = testAt;
        arm(c, WINDOW + 1, first == 0 ? 0 : first + 60_000L, false);
        return first;
    }

    static long next(Context c) throws Exception {
        SharedPreferences prefs = store(c);
        JSONArray plan = new JSONArray(prefs.getString("plan","[]"));
        long first = plan.length() == 0 ? 0 : plan.getJSONObject(0).getLong("at");
        long test = prefs.getLong("test",0);
        return test > 0 && (first == 0 || test < first) ? test : first;
    }
}
