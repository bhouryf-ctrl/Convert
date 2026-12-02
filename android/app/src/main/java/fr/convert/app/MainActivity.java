package fr.convert.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/** Écran principal : affiche la page de l'application et démarre la surveillance. */
public class MainActivity extends Activity {
    static final int REQ_NOTIF = 1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FrameLayout root = new FrameLayout(this);
        // Laisse la barre d'état et la barre de navigation visibles au-dessus de la page.
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        WebView web = WebHolder.attach(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        ContextCompat.startForegroundService(this, new Intent(this, MonitorService.class));
    }

    @Override
    public void onBackPressed() {
        // Retour : l'application passe en arrière-plan, la surveillance continue.
        moveTaskToBack(true);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQ_NOTIF) {
            WebHolder.permissionResult(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
            // La notification de surveillance devient visible maintenant qu'elle est autorisée.
            ContextCompat.startForegroundService(this, new Intent(this, MonitorService.class));
        }
    }

    @Override
    protected void onDestroy() {
        WebHolder.detach(this);
        super.onDestroy();
    }
}
