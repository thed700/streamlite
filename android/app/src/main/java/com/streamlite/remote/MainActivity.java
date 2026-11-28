package com.streamlite.remote;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * StreamLite Remote: a thin player for the StreamLite desktop app.
 * The PC does the torrent work; this app shows the player UI that the PC serves
 * (turn on "Phone access" in the desktop app and paste the link here once).
 */
public class MainActivity extends Activity {
    private static final String PREFS = "streamlite";
    private static final String KEY_URL = "server_url";

    private SharedPreferences prefs;
    private WebView web;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0b0e14"));
        setContentView(root);

        String saved = prefs.getString(KEY_URL, "");
        if (saved.isEmpty()) {
            showSetup(null);
        } else {
            showWeb(saved);
        }
    }

    // ---------- Setup screen ----------

    private void showSetup(String message) {
        destroyWeb();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root.removeAllViews();

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(24);
        box.setPadding(pad, pad * 2, pad, pad);

        TextView title = new TextView(this);
        title.setText("StreamLite");
        title.setTextColor(Color.parseColor("#7aa8ff"));
        title.setTextSize(28);
        box.addView(title);

        TextView help = new TextView(this);
        help.setText("On your PC open StreamLite \u2192 Phone access, turn it on, copy the link and paste it here.\n"
                + "Your phone and PC must be on the same Wi-Fi (or connected through a VPN).");
        help.setTextColor(Color.parseColor("#8b93a7"));
        help.setTextSize(15);
        help.setPadding(0, dp(12), 0, dp(16));
        box.addView(help);

        final EditText input = new EditText(this);
        input.setHint("http://192.168.x.x:8765/?t=\u2026");
        input.setHintTextColor(Color.parseColor("#5b6377"));
        input.setTextColor(Color.WHITE);
        input.setSingleLine(true);
        input.setText(prefs.getString(KEY_URL, ""));
        box.addView(input, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        if (message != null) {
            TextView err = new TextView(this);
            err.setText(message);
            err.setTextColor(Color.parseColor("#ff7a85"));
            err.setPadding(0, dp(8), 0, 0);
            box.addView(err);
        }

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        buttons.setPadding(0, dp(16), 0, 0);

        Button paste = new Button(this);
        paste.setText("Paste");
        paste.setOnClickListener(v -> {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null && cm.hasPrimaryClip()) {
                ClipData.Item item = cm.getPrimaryClip().getItemAt(0);
                if (item != null && item.getText() != null) input.setText(item.getText().toString().trim());
            }
        });
        buttons.addView(paste);

        Button connect = new Button(this);
        connect.setText("Connect");
        connect.setOnClickListener(v -> {
            String url = input.getText().toString().trim();
            if (!url.matches("(?i)^https?://\\S+$")) {
                Toast.makeText(this, "Enter the full link, starting with http://", Toast.LENGTH_LONG).show();
                return;
            }
            prefs.edit().putString(KEY_URL, url).apply();
            showWeb(url);
        });
        buttons.addView(connect);
        box.addView(buttons);

        root.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));
    }

    // ---------- Player (WebView) ----------

    private void showWeb(final String url) {
        destroyWeb();
        root.removeAllViews();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0b0e14"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new Bridge(), "StreamLiteAndroid");

        final Uri server = Uri.parse(url);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (server.getHost() != null && server.getHost().equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showSetup("Cannot reach the PC. Is StreamLite running with Phone access on, on the same network?");
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) { callback.onCustomViewHidden(); return; }
                customView = view;
                customCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                setFullscreenUi(true);
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView);
                customView = null;
                if (customCallback != null) customCallback.onCustomViewHidden();
                customCallback = null;
                web.setVisibility(View.VISIBLE);
                setFullscreenUi(false);
            }
        });

        web.setDownloadListener((dlUrl, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(dlUrl));
                String cookie = CookieManager.getInstance().getCookie(dlUrl);
                if (cookie != null) req.addRequestHeader("Cookie", cookie);
                req.addRequestHeader("User-Agent", userAgent);
                String name = URLUtil.guessFileName(dlUrl, contentDisposition, mimeType);
                req.setTitle(name);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(req);
                Toast.makeText(this, "Downloading " + name + " \u2013 see the notification. Keep the PC player open until it finishes.", Toast.LENGTH_LONG).show();
            } catch (Exception e) {
                Toast.makeText(this, "Download failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(url);
    }

    /** Called from the page (JavaScript) via window.StreamLiteAndroid. */
    private class Bridge {
        @JavascriptInterface
        public void changeServer() {
            runOnUiThread(() -> showSetup(null));
        }
    }

    private void destroyWeb() {
        if (customView != null) {
            root.removeView(customView);
            customView = null;
            setFullscreenUi(false);
        }
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
    }

    private void setFullscreenUi(boolean on) {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(on
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                : View.SYSTEM_UI_FLAG_VISIBLE);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    // ---------- Back button ----------

    @Override
    public void onBackPressed() {
        if (customView != null) {
            web.getWebChromeClient().onHideCustomView();
            return;
        }
        if (web == null) { super.onBackPressed(); return; }
        // In the player view "Back" returns to the results; on the results screen it leaves the app.
        web.evaluateJavascript(
                "(function(){var p=document.getElementById('player');"
                        + "if(p&&!p.classList.contains('hidden')){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return 'handled';}"
                        + "return 'exit';})()",
                value -> { if (value != null && value.contains("exit")) finish(); });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        destroyWeb();
        super.onDestroy();
    }
}
