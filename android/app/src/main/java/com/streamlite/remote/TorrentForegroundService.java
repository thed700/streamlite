package com.streamlite.remote;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class TorrentForegroundService extends Service {
    public static final String CHANNEL_ID = "streamlite_streaming";
    public static final int NOTIF_ID = 4201;

    public static final String ACTION_START = "com.streamlite.remote.ACTION_START";
    public static final String ACTION_UPDATE = "com.streamlite.remote.ACTION_UPDATE";
    public static final String ACTION_STOP = "com.streamlite.remote.ACTION_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_STATUS = "status";

    private static volatile Runnable onStopCallback;
    private String currentTitle = "StreamLite";
    private PowerManager.WakeLock wakeLock;

    public static void setOnStopCallback(Runnable callback) {
        onStopCallback = callback;
    }

    public static void start(Context ctx, String title, String status) {
        try {
            Intent i = new Intent(ctx, TorrentForegroundService.class);
            i.setAction(ACTION_START);
            i.putExtra(EXTRA_TITLE, title != null && !title.isEmpty() ? title : "StreamLite");
            i.putExtra(EXTRA_STATUS, status != null ? status : "Connecting to peers...");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(i);
            } else {
                ctx.startService(i);
            }
        } catch (Exception ignored) { }
    }

    public static void update(Context ctx, String title, String status) {
        try {
            Intent i = new Intent(ctx, TorrentForegroundService.class);
            i.setAction(ACTION_UPDATE);
            if (title != null) i.putExtra(EXTRA_TITLE, title);
            if (status != null) i.putExtra(EXTRA_STATUS, status);
            ctx.startService(i);
        } catch (Exception ignored) { }
    }

    public static void stop(Context ctx) {
        try {
            ctx.stopService(new Intent(ctx, TorrentForegroundService.class));
        } catch (Exception ignored) { }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            Runnable cb = onStopCallback;
            if (cb != null) {
                try { cb.run(); } catch (Exception ignored) { }
            }
            if (wakeLock != null && wakeLock.isHeld()) { try { wakeLock.release(); } catch (Exception ignored) {} }
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        String t = intent.getStringExtra(EXTRA_TITLE);
        if (t != null && !t.isEmpty()) currentTitle = t;
        String status = intent.getStringExtra(EXTRA_STATUS);
        if (status == null || status.isEmpty()) status = "Streaming active";

        Notification notif = buildNotification(currentTitle, status);
        if (ACTION_START.equals(action)) {
            try {
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "StreamLite::Torrent");
                }
                if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(4 * 60 * 60 * 1000L);
            } catch (Exception ignored) {}
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, notif);
        }
        return START_NOT_STICKY;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                        CHANNEL_ID,
                        "Active Streams",
                        NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Keeps active StreamLite torrent streams running smoothly in the background.");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private Notification buildNotification(String title, String status) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        Intent stopIntent = new Intent(this, TorrentForegroundService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stopIntent, piFlags);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        Notification.Action stopAction = new Notification.Action.Builder(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Stop",
                stopPi
        ).build();

        return b.setContentTitle("StreamLite • " + title)
                .setContentText(status)
                .setSmallIcon(R.drawable.ic_launcher)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openPi)
                .addAction(stopAction)
                .build();
    }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) { try { wakeLock.release(); } catch (Exception ignored) {} }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
