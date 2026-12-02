package fr.convert.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Garde la page de l'application (WebView) en vie tant que le processus tourne,
 * même quand l'écran de l'application est fermé : la surveillance (monitor.js)
 * continue ainsi en arrière-plan, maintenue par MonitorService.
 *
 * Fournit aussi :
 *  - le relais /proxy?u=… : la page ne peut pas interroger directement les API
 *    des plateformes (CORS), le téléphone le fait à sa place ;
 *  - le pont JavaScript « ConvertAndroid » (notifications) ;
 *  - un réveil toutes les 5 s, car Android ralentit les minuteries d'une page cachée.
 */
final class WebHolder {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    static final String START_URL = ORIGIN + "/assets/web/index.html";
    static final String CHANNEL_ALERTS = "alerts";

    /** Seuls ces hôtes peuvent être interrogés par le relais. */
    private static final Set<String> ALLOWED_HOSTS = new HashSet<>(Arrays.asList(
            "api.kraken.com", "api.exchange.coinbase.com", "www.bitstamp.net", "api.binance.com"));
    private static final long WAKE_MS = 5000;

    private static WebView web;
    private static Activity activity;            // écran affiché, s'il y en a un
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static int notificationId = 100;

    private static final Runnable wake = new Runnable() {
        @Override public void run() {
            if (web == null) return;
            web.evaluateJavascript("window.__convertWake && window.__convertWake()", null);
            main.postDelayed(this, WAKE_MS);
        }
    };

    private WebHolder() {}

    /** Crée la page (une seule fois) et la rattache à l'écran donné. */
    @SuppressLint("SetJavaScriptEnabled")
    static WebView attach(Activity a) {
        activity = a;
        if (web == null) {
            Context app = a.getApplicationContext();
            web = new WebView(new MutableContextWrapper(app));
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setAllowFileAccess(false);
            s.setAllowContentAccess(false);
            s.setMediaPlaybackRequiresUserGesture(false);   // bip des alertes
            web.addJavascriptInterface(new Bridge(app), "ConvertAndroid");
            web.setWebViewClient(new Client(app));
            web.loadUrl(START_URL);
            main.postDelayed(wake, WAKE_MS);
            createAlertChannel(app);
        }
        ((MutableContextWrapper) web.getContext()).setBaseContext(a);
        if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
        return web;
    }

    /** L'écran se ferme : la page continue à tourner, sans lui. */
    static void detach(Activity a) {
        if (activity != a || web == null) return;
        activity = null;
        if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
        ((MutableContextWrapper) web.getContext()).setBaseContext(a.getApplicationContext());
    }

    /** Arrêt complet de la surveillance. */
    static void destroy() {
        main.removeCallbacks(wake);
        if (activity != null) activity.finish();
        activity = null;
        if (web != null) {
            if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
    }

    static void permissionResult(boolean granted) {
        if (web != null) web.evaluateJavascript("window.__convertPermission && window.__convertPermission(" + granted + ")", null);
    }

    static boolean notificationsAllowed(Context c) {
        return NotificationManagerCompat.from(c).areNotificationsEnabled()
                && (Build.VERSION.SDK_INT < 33
                || ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
    }

    private static void createAlertChannel(Context c) {
        NotificationChannel ch = new NotificationChannel(CHANNEL_ALERTS,
                c.getString(R.string.channel_alerts), NotificationManager.IMPORTANCE_HIGH);
        c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
    }

    /** Méthodes appelables depuis la page (mobile.js). */
    private static final class Bridge {
        private final Context app;
        Bridge(Context app) { this.app = app; }

        @JavascriptInterface
        public boolean notificationsAllowed() { return WebHolder.notificationsAllowed(app); }

        @JavascriptInterface
        public void requestNotifications() {
            main.post(() -> {
                if (notificationsAllowed()) { permissionResult(true); return; }
                if (Build.VERSION.SDK_INT >= 33 && activity != null) {
                    activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, MainActivity.REQ_NOTIF);
                } else {
                    // Notifications coupées dans les réglages du téléphone : on y envoie l'utilisateur.
                    Intent i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, app.getPackageName())
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    app.startActivity(i);
                    permissionResult(false);
                }
            });
        }

        @JavascriptInterface
        public void notify(String title, String body) {
            if (!WebHolder.notificationsAllowed(app)) return;
            PendingIntent open = PendingIntent.getActivity(app, 0,
                    new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                    PendingIntent.FLAG_IMMUTABLE);
            NotificationCompat.Builder n = new NotificationCompat.Builder(app, CHANNEL_ALERTS)
                    .setSmallIcon(R.drawable.ic_stat_convert)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setContentIntent(open)
                    .setAutoCancel(true);
            try {
                NotificationManagerCompat.from(app).notify(notificationId++, n.build());
            } catch (SecurityException e) { /* permission retirée entre-temps */ }
        }
    }

    /** Sert les fichiers de l'application et relaie les requêtes vers les plateformes. */
    private static final class Client extends WebViewClient {
        private final WebViewAssetLoader assets;

        Client(Context app) {
            assets = new WebViewAssetLoader.Builder()
                    .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(app))
                    .build();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if ("appassets.androidplatform.net".equals(u.getHost()) && "/proxy".equals(u.getPath())) {
                return proxy(u.getQueryParameter("u"));
            }
            return assets.shouldInterceptRequest(u);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            // Les liens externes s'ouvrent dans le navigateur, pas dans l'application.
            Uri u = req.getUrl();
            if ("appassets.androidplatform.net".equals(u.getHost())) return false;
            try {
                view.getContext().startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception ignored) { }
            return true;
        }

        private static WebResourceResponse proxy(String target) {
            Uri t = target == null ? null : Uri.parse(target);
            if (t == null || !"https".equals(t.getScheme()) || !ALLOWED_HOSTS.contains(t.getHost())) {
                return json(403, "Forbidden", "{\"error\":\"hôte non autorisé\"}");
            }
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(target).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                c.setRequestProperty("User-Agent", "convert-arbitrage");
                c.setRequestProperty("Accept", "application/json");
                int code = c.getResponseCode();
                InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
                byte[] body = in == null ? new byte[0] : readAll(in);
                if (code >= 300 && code < 400) code = 502;  // statut refusé par WebResourceResponse
                String reason = c.getResponseMessage();
                return response(code, reason == null || reason.isEmpty() ? "HTTP " + code : reason, body);
            } catch (IOException e) {
                return json(502, "Bad Gateway", "{\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}");
            } finally {
                if (c != null) c.disconnect();
            }
        }

        private static byte[] readAll(InputStream in) throws IOException {
            try (InputStream s = in) {
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = s.read(buf)) > 0) out.write(buf, 0, n);
                return out.toByteArray();
            }
        }

        private static WebResourceResponse json(int code, String reason, String body) {
            return response(code, reason, body.getBytes(StandardCharsets.UTF_8));
        }

        private static WebResourceResponse response(int code, String reason, byte[] body) {
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse("application/json", "utf-8", code, reason, headers,
                    new ByteArrayInputStream(body));
        }
    }
}
