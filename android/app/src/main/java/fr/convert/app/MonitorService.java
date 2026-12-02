package fr.convert.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Service de premier plan : garde l'application active (et le processeur éveillé)
 * pour que la surveillance continue écran éteint ou application fermée.
 * Une notification permanente l'indique, avec un bouton « Arrêter ».
 */
public class MonitorService extends Service {
    static final String ACTION_STOP = "fr.convert.app.STOP";
    private static final String CHANNEL = "monitor";
    private static final int ID = 1;
    private PowerManager.WakeLock lock;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopAll();
            return START_NOT_STICKY;
        }
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,
                getString(R.string.channel_monitor), NotificationManager.IMPORTANCE_LOW));

        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, MonitorService.class).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_convert)
                .setContentTitle(getString(R.string.monitor_title))
                .setContentText(getString(R.string.monitor_text))
                .setContentIntent(open)
                .addAction(0, getString(R.string.stop), stop)
                .setOngoing(true)
                .build();
        ServiceCompat.startForeground(this, ID, n,
                Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);

        if (lock == null) {
            lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "convert:monitor");
            lock.setReferenceCounted(false);
            lock.acquire();
        }
        // Si Android arrête le processus, il n'y a plus de page à faire tourner :
        // l'utilisateur relance l'application.
        return START_NOT_STICKY;
    }

    private void stopAll() {
        WebHolder.destroy();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (lock != null && lock.isHeld()) lock.release();
        lock = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
