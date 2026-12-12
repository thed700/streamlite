package com.streamlite.remote;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.view.MotionEvent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.KeyEvent;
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

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.libtorrent4j.Priority;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.SessionParams;
import org.libtorrent4j.SettingsPack;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;
import org.libtorrent4j.TorrentStatus;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final String PREFS = "streamlite";
    private static final String KEY_URL = "server_url";
    private static final String KEY_CACHE_GB = "cache_limit_gb";
    private static final String STANDALONE_URL = "file:///android_asset/www/index.html";
    private static final String EXTRA_TRACKERS =
            "&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce"
            + "&tr=udp%3A%2F%2Fopen.tracker.cl%3A1337%2Fannounce"
            + "&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce"
            + "&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce"
            + "&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce"
            + "&tr=udp%3A%2F%2Ftracker.openbittorrent.com%3A6969%2Fannounce"
            + "&tr=udp%3A%2F%2Fopen.demonii.com%3A1337%2Fannounce"
            + "&tr=udp%3A%2F%2Fexplodie.org%3A6969%2Fannounce"
            + "&tr=udp%3A%2F%2Ftracker.moeking.me%3A6969%2Fannounce"
            + "&tr=udp%3A%2F%2Fopentracker.io%3A6969%2Fannounce"
            + "&tr=udp%3A%2F%2Fp4p.arenabg.com%3A1337%2Fannounce"
            + "&tr=udp%3A%2F%2Ftracker.dler.org%3A6969%2Fannounce"
            + "&tr=https%3A%2F%2Ftracker.tamersunion.org%3A443%2Fannounce";

    private SharedPreferences prefs;
    private WebView web;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;

    private FrameLayout nativePlayerWrap;
    private PlayerView playerView;
    private ExoPlayer exoPlayer;

    private final ExecutorService bg = Executors.newCachedThreadPool();
    private final ScheduledExecutorService ticker = Executors.newSingleThreadScheduledExecutor();
    private SessionManager ltSession;
    private volatile TorrentHandle activeHandle;
    private volatile File activeVideoFile;
    private volatile long activeVideoSize = 0;
    private volatile int activeFirstPiece = 0;
    private volatile int activeLastPiece = 0;
    private volatile int activePieceLength = 0;
    private volatile String activeStreamTitle = "StreamLite";
    private volatile int cacheLimitGb = 0;
    private final List<File> activeSubFiles = new ArrayList<>();
    private File cacheDir;
    private ServerSocket httpServer;
    private int httpPort = 0;
    private volatile boolean running = true;
    private volatile int streamSessionId = 0;
    private final Object torrentLock = new Object();
    private volatile String activeMime = "video/mp4";
    private volatile long activeFileOffset = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        cacheLimitGb = prefs.getInt(KEY_CACHE_GB, 0);
        cacheDir = new File(getCacheDir(), "streamlite-torrents");
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0c0c10"));
        getWindow().setStatusBarColor(Color.parseColor("#0c0c10"));
        getWindow().setNavigationBarColor(Color.parseColor("#09090d"));
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 101);
            }
        }

        TorrentForegroundService.setOnStopCallback(() -> runOnUiThread(() -> {
            final int sid = ++streamSessionId;
            closeExoPlayer(true);
            bg.execute(() -> { synchronized (torrentLock) { if (sid == streamSessionId) stopNativeTorrentLocked(); } });
        }));

        startHttpServer();
        startStatsTicker();
        bg.execute(() -> { try { ensureLtSession(); } catch (Throwable ignored) { } });

        String saved = prefs.getString(KEY_URL, "");
        if (!saved.isEmpty()) {
            showWeb(saved, false);
        } else {
            showWeb(STANDALONE_URL, true);
        }
    }

    private void startStatsTicker() {
        ticker.scheduleAtFixedRate(() -> {
            TorrentHandle th = activeHandle;
            if (!running || th == null) return;
            try {
                TorrentStatus st = th.status();
                emitJsStats(th);
                String speed = fmtSpeed(st.downloadRate());
                int pct = Math.min(100, Math.max(0, Math.round(st.progress() * 100f)));
                String statusLine = "↓ " + speed + " · " + st.numPeers() + " peers · " + pct + "%";
                TorrentForegroundService.update(this, activeStreamTitle, statusLine);
            } catch (Exception ignored) { }
        }, 1500, 1500, TimeUnit.MILLISECONDS);
    }

    // ---------- Local Piece-Aware HTTP Range Server (LAN-accessible for Cast/DLNA) ----------

    private void startHttpServer() {
        bg.execute(() -> {
            try {
                httpServer = new ServerSocket(0, 32, InetAddress.getByName("0.0.0.0"));
                httpPort = httpServer.getLocalPort();
                while (running && !httpServer.isClosed()) {
                    final Socket client = httpServer.accept();
                    bg.execute(() -> handleHttpClient(client));
                }
            } catch (Exception ignored) { }
        });
    }

    private String getLanIp() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;
                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        return addr.getHostAddress();
                    }
                }
            }
        } catch (Exception ignored) { }
        return "127.0.0.1";
    }

    private String toCastableUrl(String url) {
        if (url == null) return "";
        if (url.startsWith("http://127.0.0.1:")) {
            return url.replace("http://127.0.0.1:", "http://" + getLanIp() + ":");
        }
        return url;
    }

    private int pieceForOffset(long filePos) {
        if (activePieceLength <= 0) return activeFirstPiece;
        long abs = activeFileOffset + filePos;
        int p = (int) (abs / activePieceLength);
        return Math.max(activeFirstPiece, Math.min(activeLastPiece, p));
    }

    /** Ask libtorrent for the next few pieces right after the playback position (smooth streaming + fast seek). */
    private void prefetchAhead(int piece) {
        TorrentHandle th = activeHandle;
        if (th == null || activePieceLength <= 0) return;
        try {
            int window = Math.max(6, Math.min(40, (int) ((12L * 1024 * 1024) / activePieceLength)));
            for (int k = 0; k <= window; k++) {
                int p = piece + k;
                if (p > activeLastPiece) break;
                if (th.havePiece(p)) continue;
                th.piecePriority(p, Priority.TOP_PRIORITY);
                th.setPieceDeadline(p, 150 + k * 250);
            }
        } catch (Exception ignored) { }
    }

    /** @return true when the piece is on disk, false on timeout / cancel. */
    private boolean waitForPiece(int piece, int sid) {
        TorrentHandle th = activeHandle;
        if (th == null || activePieceLength <= 0) return true;
        try {
            if (th.havePiece(piece)) return true;
            th.piecePriority(piece, Priority.TOP_PRIORITY);
            th.setPieceDeadline(piece, 0);
            long deadline = System.currentTimeMillis() + 45000;
            while (running && sid == streamSessionId && System.currentTimeMillis() < deadline) {
                if (th.havePiece(piece)) return true;
                Thread.sleep(40);
            }
        } catch (Exception ignored) { }
        return false;
    }

    private static String mimeFor(String name) {
        String n = name == null ? "" : name.toLowerCase(Locale.US);
        if (n.endsWith(".mkv")) return "video/x-matroska";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".avi")) return "video/x-msvideo";
        if (n.endsWith(".mov")) return "video/quicktime";
        if (n.endsWith(".ts")) return "video/mp2t";
        return "video/mp4";
    }

    private void handleHttpClient(Socket client) {
        try (Socket s = client) {
            s.setTcpNoDelay(true);
            s.setSendBufferSize(256 * 1024);
            BufferedReader br = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.US_ASCII));
            String reqLine = br.readLine();
            if (reqLine == null) return;
            String[] parts = reqLine.split(" ");
            String method = parts.length > 0 ? parts[0] : "GET";
            String path = parts.length > 1 ? parts[1] : "/";
            String rangeHdr = null;
            String line;
            while ((line = br.readLine()) != null && !line.isEmpty()) {
                if (line.toLowerCase(Locale.US).startsWith("range:")) {
                    rangeHdr = line.substring(6).trim();
                }
            }
            OutputStream out = new java.io.BufferedOutputStream(s.getOutputStream(), 131072);

            if (path.startsWith("/sub/")) {
                int idx = Integer.parseInt(path.substring(5));
                if (idx < 0 || idx >= activeSubFiles.size()) {
                    out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                    return;
                }
                File sf = activeSubFiles.get(idx);
                byte[] vtt = readSubAsVtt(sf).getBytes(StandardCharsets.UTF_8);
                String hdr = "HTTP/1.1 200 OK\r\nContent-Type: text/vtt; charset=utf-8\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: " + vtt.length + "\r\n\r\n";
                out.write(hdr.getBytes(StandardCharsets.US_ASCII));
                out.write(vtt);
                out.flush();
                return;
            }

            File f = activeVideoFile;
            long total = activeVideoSize > 0 ? activeVideoSize : (f != null ? f.length() : 0);
            if (f == null || total <= 0 || !path.startsWith("/video")) {
                out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();
                return;
            }

            long start = 0;
            long end = total - 1;
            int status = 200;
            if (rangeHdr != null && rangeHdr.startsWith("bytes=")) {
                String[] r = rangeHdr.substring(6).split("-", -1);
                try {
                    if (r[0].isEmpty()) {
                        long suffix = Long.parseLong(r[1]);          // bytes=-N  (last N bytes)
                        start = Math.max(0, total - suffix);
                    } else {
                        start = Long.parseLong(r[0]);
                        if (r.length > 1 && !r[1].isEmpty()) end = Math.min(Long.parseLong(r[1]), total - 1);
                    }
                    status = 206;
                } catch (NumberFormatException ignored) { start = 0; end = total - 1; }
            }
            if (start > end || start >= total) {
                out.write(("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */" + total + "\r\nContent-Length: 0\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                out.flush();
                return;
            }

            long len = end - start + 1;
            StringBuilder hdr = new StringBuilder();
            hdr.append("HTTP/1.1 ").append(status == 206 ? "206 Partial Content" : "200 OK").append("\r\n");
            hdr.append("Content-Type: ").append(activeMime).append("\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\n");
            if (status == 206) hdr.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(total).append("\r\n");
            hdr.append("Content-Length: ").append(len).append("\r\nConnection: close\r\n\r\n");
            out.write(hdr.toString().getBytes(StandardCharsets.US_ASCII));
            if ("HEAD".equalsIgnoreCase(method)) { out.flush(); return; }
            out.flush();

            int sid = streamSessionId;
            int lastPrefetched = -1;
            // The file may not exist on disk yet (libtorrent creates it with the first written piece).
            long waitFile = System.currentTimeMillis() + 45000;
            while (!f.exists() && running && sid == streamSessionId && System.currentTimeMillis() < waitFile) Thread.sleep(50);
            if (!f.exists()) return;

            try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
                long pos = start;
                long left = len;
                byte[] buf = new byte[131072];
                while (left > 0 && running && sid == streamSessionId) {
                    int toRead = (int) Math.min(buf.length, left);
                    if (activePieceLength > 0) {
                        int piece = pieceForOffset(pos);
                        if (piece != lastPrefetched) { prefetchAhead(piece); lastPrefetched = piece; }
                        if (!waitForPiece(piece, sid)) return;        // closing the socket lets the player retry
                        long abs = activeFileOffset + pos;
                        long untilBoundary = activePieceLength - (abs % activePieceLength);
                        toRead = (int) Math.min(toRead, untilBoundary);   // never cross into a piece we do not have yet
                    }
                    raf.seek(pos);
                    int n = raf.read(buf, 0, toRead);
                    if (n <= 0) {
                        Thread.sleep(40);
                        continue;
                    }
                    out.write(buf, 0, n);
                    pos += n;
                    left -= n;
                }
                out.flush();
            }
        } catch (Exception ignored) { }
    }

    // ---------- PC Remote Setup Screen ----------

    private void showSetup(String message) {
        destroyWeb();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root.removeAllViews();

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(24);
        box.setPadding(pad, pad * 2, pad, pad);

        TextView title = new TextView(this);
        title.setText("StreamLite — PC Mode");
        title.setTextColor(Color.parseColor("#e50914"));
        title.setTextSize(26);
        box.addView(title);

        TextView help = new TextView(this);
        help.setText("Paste the Phone access link from your PC StreamLite app, or switch back to Standalone mode to stream directly on this device.");
        help.setTextColor(Color.parseColor("#989bad"));
        help.setTextSize(14);
        help.setPadding(0, dp(12), 0, dp(16));
        box.addView(help);

        final EditText input = new EditText(this);
        input.setHint("http://192.168.x.x:8765/?t=...");
        input.setHintTextColor(Color.parseColor("#5b6377"));
        input.setTextColor(Color.WHITE);
        input.setSingleLine(true);
        input.setText(prefs.getString(KEY_URL, ""));
        box.addView(input, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        if (message != null) {
            TextView err = new TextView(this);
            err.setText(message);
            err.setTextColor(Color.parseColor("#ff6b78"));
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
        connect.setText("Connect PC");
        connect.setOnClickListener(v -> {
            String url = input.getText().toString().trim();
            if (!url.matches("(?i)^https?://\\S+$")) {
                Toast.makeText(this, "Enter the full link starting with http://", Toast.LENGTH_LONG).show();
                return;
            }
            prefs.edit().putString(KEY_URL, url).apply();
            showWeb(url, false);
        });
        buttons.addView(connect);

        Button standalone = new Button(this);
        standalone.setText("Standalone");
        standalone.setOnClickListener(v -> {
            prefs.edit().remove(KEY_URL).apply();
            showWeb(STANDALONE_URL, true);
        });
        buttons.addView(standalone);

        box.addView(buttons);
        root.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));
    }

    // ---------- WebView Shell ----------

    private void showWeb(final String url, final boolean isStandalone) {
        destroyWeb();
        root.removeAllViews();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0c0c10"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        if (isStandalone) {
            web.addJavascriptInterface(new NativeBridge(), "StreamLiteNative");
        } else {
            web.addJavascriptInterface(new RemoteBridge(), "StreamLiteAndroid");
        }

        final Uri server = Uri.parse(url);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("file".equals(u.getScheme())) return false;
                if (server.getHost() != null && server.getHost().equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!isStandalone && request.isForMainFrame()) {
                    showSetup("Cannot reach PC. Switching to PC setup or tap Standalone.");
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
                Toast.makeText(this, "Downloading " + name, Toast.LENGTH_LONG).show();
            } catch (Exception e) {
                Toast.makeText(this, "Download failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(url);
        web.requestFocus();
    }

    // ---------- Native Media3 ExoPlayer Overlay (Audio/Sub Track Switcher + Cast/DLNA) ----------

    private Button makeOverlayBtn(String text, View.OnClickListener listener) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(13);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        b.setPadding(dp(14), dp(8), dp(14), dp(8));
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setColor(Color.parseColor("#66000000"));
        bg.setCornerRadius(dp(20));
        bg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        b.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, 0, dp(8), 0);
        b.setLayoutParams(lp);
        b.setFocusable(true);
        b.setOnClickListener(listener);
        return b;
    }

    private void openExoPlayer(String streamUrl, String title, String quality, JSONArray subs) {
        closeExoPlayer(false);
        setFullscreenUi(true);

        nativePlayerWrap = new FrameLayout(this);
        nativePlayerWrap.setBackgroundColor(Color.BLACK);

        playerView = new PlayerView(this);
        playerView.setUseController(true);
        playerView.setShowSubtitleButton(true);
        playerView.setOnTouchListener(new View.OnTouchListener() {
            float startX = 0, startY = 0;
            boolean dragging = false;
            int mode = 0; // 1=brightness, 2=volume, 3=seek
            long basePos = 0;
            int baseVol = 0;
            float baseBri = 0.5f;
            final AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

            @Override
            public boolean onTouch(View vw, MotionEvent ev) {
                if (exoPlayer == null) return false;
                int w = vw.getWidth(), h = vw.getHeight();
                if (ev.getAction() == MotionEvent.ACTION_DOWN) {
                    startX = ev.getX(); startY = ev.getY();
                    dragging = false; mode = 0;
                    basePos = exoPlayer.getCurrentPosition();
                    baseVol = am != null ? am.getStreamVolume(AudioManager.STREAM_MUSIC) : 0;
                    float curB = getWindow().getAttributes().screenBrightness;
                    baseBri = curB < 0 ? 0.5f : curB;
                } else if (ev.getAction() == MotionEvent.ACTION_MOVE) {
                    float dx = ev.getX() - startX, dy = ev.getY() - startY;
                    if (!dragging && (Math.abs(dx) > 36 || Math.abs(dy) > 36)) {
                        dragging = true;
                        if (Math.abs(dx) > Math.abs(dy)) mode = 3;
                        else mode = startX < w * 0.5f ? 1 : 2;
                    }
                    if (dragging) {
                        if (mode == 1) {
                            float nb = Math.max(0.05f, Math.min(1f, baseBri - dy / Math.max(200f, h)));
                            WindowManager.LayoutParams lp = getWindow().getAttributes();
                            lp.screenBrightness = nb;
                            getWindow().setAttributes(lp);
                        } else if (mode == 2 && am != null) {
                            int maxV = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                            int nv = Math.max(0, Math.min(maxV, baseVol + Math.round((-dy / Math.max(200f, h)) * maxV)));
                            am.setStreamVolume(AudioManager.STREAM_MUSIC, nv, 0);
                        } else if (mode == 3) {
                            long np = Math.max(0, basePos + (long) ((dx / Math.max(200f, w)) * 90000));
                            exoPlayer.seekTo(np);
                        }
                        return true;
                    }
                }
                return false;
            }
        });
        nativePlayerWrap.addView(playerView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout topActions = new LinearLayout(this);
        topActions.setOrientation(LinearLayout.HORIZONTAL);
        topActions.setGravity(Gravity.CENTER_VERTICAL);
        topActions.setPadding(dp(14), dp(14), dp(14), dp(28));
        topActions.setBackground(new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.parseColor("#CC000000"), Color.TRANSPARENT}));

        topActions.addView(makeOverlayBtn("‹  Back", v -> closeExoPlayer(true)));

        if (quality != null && !quality.isEmpty()) {
            TextView qBadge = new TextView(this);
            qBadge.setText("  " + quality + "  ");
            qBadge.setTextColor(Color.parseColor("#46d369"));
            qBadge.setBackgroundColor(Color.parseColor("#CC14141b"));
            qBadge.setPadding(dp(8), dp(6), dp(8), dp(6));
            topActions.addView(qBadge);
        }

        topActions.addView(makeOverlayBtn("Audio", v -> showTrackPicker(C.TRACK_TYPE_AUDIO, "Select Audio Track")));
        topActions.addView(makeOverlayBtn("Subtitles", v -> showTrackPicker(C.TRACK_TYPE_TEXT, "Select Subtitles")));
        topActions.addView(makeOverlayBtn("Cast", v -> launchCastIntent(streamUrl, title)));
        topActions.addView(makeOverlayBtn("VLC", v -> launchExternalVideo(streamUrl, title)));

        android.widget.HorizontalScrollView topScroll = new android.widget.HorizontalScrollView(this);
        topScroll.setHorizontalScrollBarEnabled(false);
        topScroll.addView(topActions);
        nativePlayerWrap.addView(topScroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START));
        root.addView(nativePlayerWrap, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(30000)
                .setAllowCrossProtocolRedirects(true);
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this)
                .setEnableDecoderFallback(true)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(20000, 90000, 1200, 2500)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();
        exoPlayer = new ExoPlayer.Builder(this, renderers)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(httpFactory))
                .setLoadControl(loadControl)
                .setSeekBackIncrementMs(10000)
                .setSeekForwardIncrementMs(10000)
                .build();
        exoPlayer.addListener(new Player.Listener() {
            int retries = 0;
            @Override
            public void onPlayerError(PlaybackException error) {
                boolean io = error.errorCode >= PlaybackException.ERROR_CODE_IO_UNSPECIFIED
                        && error.errorCode < PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED;
                if (io && retries < 4 && exoPlayer != null) {
                    retries++;
                    long pos = exoPlayer.getCurrentPosition();
                    Toast.makeText(MainActivity.this, "Buffering… (" + retries + "/4)", Toast.LENGTH_SHORT).show();
                    exoPlayer.prepare();
                    exoPlayer.seekTo(pos);
                    exoPlayer.setPlayWhenReady(true);
                    return;
                }
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("This format can't be played inside the app")
                        .setMessage("Code: " + error.getErrorCodeName() + "\nThe video uses a codec this phone cannot decode. Open it in VLC / MX Player — it keeps streaming from StreamLite.")
                        .setPositiveButton("Open in VLC / MX", (d, w) -> launchExternalVideo(streamUrl, title))
                        .setNegativeButton("Close", null)
                        .show();
            }
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) retries = 0;
            }
        });
        playerView.setPlayer(exoPlayer);

        MediaItem.Builder mb = new MediaItem.Builder().setUri(Uri.parse(streamUrl));
        if (streamUrl.toLowerCase(Locale.US).contains(".m3u8")) mb.setMimeType(MimeTypes.APPLICATION_M3U8);
        if (subs != null && subs.length() > 0) {
            List<MediaItem.SubtitleConfiguration> subConfigs = new ArrayList<>();
            for (int i = 0; i < subs.length(); i++) {
                JSONObject so = subs.optJSONObject(i);
                if (so == null) continue;
                String sUrl = so.optString("url", "");
                if (sUrl.isEmpty()) continue;
                subConfigs.add(new MediaItem.SubtitleConfiguration.Builder(Uri.parse(sUrl))
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLanguage(so.optString("lang", "en"))
                        .setLabel(so.optString("label", "Subtitle " + (i + 1)))
                        .setSelectionFlags(i == 0 ? C.SELECTION_FLAG_DEFAULT : 0)
                        .build());
            }
            mb.setSubtitleConfigurations(subConfigs);
        }
        exoPlayer.setMediaItem(mb.build());
        exoPlayer.prepare();
        exoPlayer.setPlayWhenReady(true);
    }

    private void showTrackPicker(int trackType, String dialogTitle) {
        if (exoPlayer == null) return;
        Tracks tracks = exoPlayer.getCurrentTracks();
        List<String> labels = new ArrayList<>();
        List<Tracks.Group> groups = new ArrayList<>();
        List<Integer> indices = new ArrayList<>();
        int checked = -1;

        boolean allowDisable = (trackType == C.TRACK_TYPE_TEXT);
        if (allowDisable) {
            labels.add("Off");
            groups.add(null);
            indices.add(-1);
            if (exoPlayer.getTrackSelectionParameters().disabledTrackTypes.contains(C.TRACK_TYPE_TEXT)) {
                checked = 0;
            }
        }

        for (Tracks.Group g : tracks.getGroups()) {
            if (g.getType() != trackType) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                Format fmt = g.getTrackFormat(i);
                StringBuilder sb = new StringBuilder();
                if (fmt.label != null && !fmt.label.isEmpty()) sb.append(fmt.label);
                else if (fmt.language != null && !fmt.language.isEmpty()) sb.append(fmt.language.toUpperCase(Locale.US));
                else sb.append(trackType == C.TRACK_TYPE_AUDIO ? "Audio Track " : "Subtitle ").append(labels.size() + 1);

                if (trackType == C.TRACK_TYPE_AUDIO) {
                    if (fmt.channelCount > 0) sb.append(" • ").append(fmt.channelCount).append("ch");
                    if (fmt.sampleMimeType != null) sb.append(" (").append(fmt.sampleMimeType.replace("audio/", "")).append(")");
                }
                if (g.isTrackSelected(i) && checked < 0) checked = labels.size();
                labels.add(sb.toString());
                groups.add(g);
                indices.add(i);
            }
        }

        if (labels.isEmpty() || (allowDisable && labels.size() == 1)) {
            Toast.makeText(this, trackType == C.TRACK_TYPE_AUDIO ? "No alternate audio tracks found." : "No subtitle tracks loaded.", Toast.LENGTH_SHORT).show();
            return;
        }

        CharSequence[] items = labels.toArray(new CharSequence[0]);
        new AlertDialog.Builder(this)
                .setTitle(dialogTitle)
                .setSingleChoiceItems(items, checked, (dlg, which) -> {
                    if (exoPlayer != null) {
                        TrackSelectionParameters.Builder pb = exoPlayer.getTrackSelectionParameters().buildUpon();
                        if (groups.get(which) == null) {
                            pb.setTrackTypeDisabled(trackType, true);
                        } else {
                            pb.setTrackTypeDisabled(trackType, false);
                            pb.setOverrideForType(new TrackSelectionOverride(groups.get(which).getMediaTrackGroup(), indices.get(which)));
                        }
                        exoPlayer.setTrackSelectionParameters(pb.build());
                    }
                    dlg.dismiss();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void closeExoPlayer(boolean returnToBrowse) {
        if (exoPlayer != null) {
            exoPlayer.release();
            exoPlayer = null;
        }
        if (nativePlayerWrap != null) {
            root.removeView(nativePlayerWrap);
            nativePlayerWrap = null;
            playerView = null;
        }
        setFullscreenUi(false);
        if (returnToBrowse && web != null) {
            web.evaluateJavascript("if(window.__slLeave)window.__slLeave();", null);
        }
    }

    private void launchExternalVideo(String url, String title) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(Uri.parse(url), "video/*");
            intent.putExtra("title", title);
            startActivity(Intent.createChooser(intent, "Open video with"));
        } catch (Exception e) {
            Toast.makeText(this, "No external player (e.g. VLC) found.", Toast.LENGTH_SHORT).show();
        }
    }

    private void launchCastIntent(String url, String title) {
        try {
            String castUrl = toCastableUrl(url);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(Uri.parse(castUrl), "video/*");
            intent.putExtra("title", title != null ? title : "StreamLite");
            intent.putExtra("secure_uri", true);
            startActivity(Intent.createChooser(intent, "Cast / DLNA stream with"));
        } catch (Exception e) {
            Toast.makeText(this, "No Cast / DLNA receiver app (e.g. Web Video Caster, BubbleUPnP, VLC) found.", Toast.LENGTH_LONG).show();
        }
    }

    // ---------- JS Bridges ----------

    private class RemoteBridge {
        @JavascriptInterface
        public void changeServer() {
            runOnUiThread(() -> showSetup(null));
        }
    }

    private class NativeBridge {
        @JavascriptInterface
        public void changeServer() {
            runOnUiThread(() -> showSetup(null));
        }

        @JavascriptInterface
        public String providers() {
            try {
                JSONArray arr = new JSONArray();
                arr.put(new JSONObject().put("id", "all").put("label", "All Sources (Fast)"));
                arr.put(new JSONObject().put("id", "yts").put("label", "YTS (Movies)"));
                arr.put(new JSONObject().put("id", "knaben").put("label", "Knaben (Multi)"));
                arr.put(new JSONObject().put("id", "apibay").put("label", "apibay"));
                arr.put(new JSONObject().put("id", "torrentio").put("label", "Torrentio"));
                return new JSONObject().put("ok", true).put("data", arr).toString();
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"Provider error\"}";
            }
        }

        @JavascriptInterface
        public void searchAsync(String jsonArgs, String cbId) {
            bg.execute(() -> {
                String res;
                try {
                    JSONObject args = new JSONObject(jsonArgs);
                    String provider = args.optString("provider", "all");
                    String query = args.optString("query", "").trim();
                    JSONArray data = performAndroidSearch(provider, query);
                    res = new JSONObject().put("ok", true).put("data", data).toString();
                } catch (Exception e) {
                    res = errJson(e.getMessage());
                }
                sendCb(cbId, res);
            });
        }

        @JavascriptInterface
        public void startAsync(String jsonArgs, String cbId) {
            bg.execute(() -> {
                String res;
                try {
                    JSONObject args = new JSONObject(jsonArgs);
                    String source = args.optString("source", "");
                    String title = args.optString("title", "StreamLite");
                    JSONObject debrid = args.optJSONObject("debrid");
                    JSONObject data = startNativeTorrent(source, title, debrid);
                    res = new JSONObject().put("ok", true).put("data", data).toString();
                } catch (Exception e) {
                    res = errJson(e.getMessage());
                }
                sendCb(cbId, res);
            });
        }

        @JavascriptInterface
        public String stop() {
            final int sid = ++streamSessionId;
            bg.execute(() -> { synchronized (torrentLock) { if (sid == streamSessionId) stopNativeTorrentLocked(); } });
            return "{\"ok\":true,\"data\":null}";
        }

        @JavascriptInterface
        public void playNative(String jsonArgs) {
            runOnUiThread(() -> {
                try {
                    JSONObject o = new JSONObject(jsonArgs);
                    openExoPlayer(o.getString("url"), o.optString("title", "StreamLite"), o.optString("quality", ""), o.optJSONArray("subtitles"));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Player error: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public String openVlc(String jsonArgs) {
            try {
                JSONObject o = new JSONObject(jsonArgs);
                String u = o.getString("url");
                runOnUiThread(() -> launchExternalVideo(u, "StreamLite"));
                return "{\"ok\":true,\"data\":{\"launched\":\"External Player\"}}";
            } catch (Exception e) {
                return errJson(e.getMessage());
            }
        }

        @JavascriptInterface
        public String castStream(String jsonArgs) {
            try {
                JSONObject o = new JSONObject(jsonArgs);
                String u = o.getString("url");
                String t = o.optString("title", "StreamLite");
                runOnUiThread(() -> launchCastIntent(u, t));
                return "{\"ok\":true}";
            } catch (Exception e) {
                return errJson(e.getMessage());
            }
        }

        @JavascriptInterface
        public String cacheInfo() {
            try {
                return new JSONObject().put("ok", true).put("data",
                        new JSONObject().put("limitGb", cacheLimitGb).put("bytes", dirSize(cacheDir))).toString();
            } catch (Exception e) {
                return errJson(e.getMessage());
            }
        }

        @JavascriptInterface
        public String setCacheLimit(String jsonArgs) {
            try {
                JSONObject o = new JSONObject(jsonArgs);
                cacheLimitGb = Math.max(0, o.optInt("limitGb", 0));
                prefs.edit().putInt(KEY_CACHE_GB, cacheLimitGb).apply();
                if (cacheLimitGb == 0 && activeHandle == null) deleteDir(cacheDir);
                else if (cacheLimitGb > 0) pruneCache(null);
                return cacheInfo();
            } catch (Exception e) {
                return errJson(e.getMessage());
            }
        }

        @JavascriptInterface
        public String clearCache() {
            if (activeHandle == null) deleteDir(cacheDir);
            return cacheInfo();
        }

        @JavascriptInterface
        public void debridTestAsync(String jsonArgs, String cbId) {
            bg.execute(() -> {
                String res;
                try {
                    JSONObject o = new JSONObject(jsonArgs);
                    JSONObject info = testAndroidDebrid(o.optString("provider", ""), o.optString("apiKey", ""));
                    res = new JSONObject().put("ok", true).put("data", info).toString();
                } catch (Exception e) {
                    res = errJson(e.getMessage());
                }
                sendCb(cbId, res);
            });
        }

        @JavascriptInterface
        public void debridCheckAsync(String jsonArgs, String cbId) {
            bg.execute(() -> {
                String res;
                try {
                    JSONObject o = new JSONObject(jsonArgs);
                    JSONObject map = checkAndroidDebridInstant(o.optString("provider", ""), o.optString("apiKey", ""), o.optJSONArray("hashes"));
                    res = new JSONObject().put("ok", true).put("data", map).toString();
                } catch (Exception e) {
                    res = errJson(e.getMessage());
                }
                sendCb(cbId, res);
            });
        }

        @JavascriptInterface
        public void searchSubtitlesAsync(String jsonArgs, String cbId) {
            bg.execute(() -> {
                String res;
                try {
                    JSONObject o = new JSONObject(jsonArgs);
                    JSONArray list = searchOnlineSubs(o.optString("query", ""));
                    res = new JSONObject().put("ok", true).put("data", list).toString();
                } catch (Exception e) {
                    res = errJson(e.getMessage());
                }
                sendCb(cbId, res);
            });
        }

        @JavascriptInterface
        public void fetchSubtitleAsync(String jsonArgs, String cbId) {
            bg.execute(() -> {
                String res;
                try {
                    JSONObject o = new JSONObject(jsonArgs);
                    String raw = httpGet(o.getString("url"));
                    String vtt = raw.trim().startsWith("WEBVTT") ? raw : srtToVtt(raw);
                    res = new JSONObject().put("ok", true).put("data", vtt).toString();
                } catch (Exception e) {
                    res = errJson(e.getMessage());
                }
                sendCb(cbId, res);
            });
        }

        @JavascriptInterface
        public String download(String jsonArgs) {
            try {
                JSONObject o = new JSONObject(jsonArgs);
                launchExternalVideo(o.getString("url"), "StreamLite");
                return "{\"ok\":true}";
            } catch (Exception e) {
                return errJson(e.getMessage());
            }
        }
    }

    private void sendCb(String cbId, String json) {
        runOnUiThread(() -> {
            if (web != null) {
                web.evaluateJavascript("if(window['" + cbId + "'])window['" + cbId + "'](" + JSONObject.quote(json) + ");", null);
            }
        });
    }

    private void emitJsStatus(String msg) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("if(window.__slStatus)window.__slStatus(" + JSONObject.quote(msg) + ");", null);
        });
    }

    private void emitJsStats(TorrentHandle th) {
        if (th == null || web == null) return;
        try {
            TorrentStatus st = th.status();
            JSONObject o = new JSONObject()
                    .put("peers", st.numPeers())
                    .put("downSpeed", st.downloadRate())
                    .put("upSpeed", st.uploadRate())
                    .put("progress", st.progress())
                    .put("downloaded", st.totalWantedDone());
            runOnUiThread(() -> {
                if (web != null) web.evaluateJavascript("if(window.__slStats)window.__slStats(" + o.toString() + ");", null);
            });
        } catch (Exception ignored) { }
    }

    private String errJson(String msg) {
        try { return new JSONObject().put("ok", false).put("error", msg == null ? "Error" : msg).toString(); }
        catch (Exception e) { return "{\"ok\":false,\"error\":\"Error\"}"; }
    }

    // ---------- Android Debrid Support (Real-Debrid / TorBox) ----------

    private JSONObject testAndroidDebrid(String provider, String apiKey) throws Exception {
        if (apiKey == null || apiKey.trim().isEmpty()) throw new Exception("API key is empty.");
        String key = apiKey.trim();
        if ("realdebrid".equals(provider)) {
            JSONObject u = new JSONObject(httpGetAuth("https://api.real-debrid.com/rest/1.0/user", key));
            return new JSONObject().put("provider", "realdebrid")
                    .put("username", u.optString("username", u.optString("email", "Connected")))
                    .put("plan", u.optString("type", "premium"));
        } else if ("torbox".equals(provider)) {
            JSONObject r = new JSONObject(httpGetAuth("https://api.torbox.app/v1/api/user/me?settings=false", key));
            JSONObject d = r.optJSONObject("data") != null ? r.getJSONObject("data") : new JSONObject();
            return new JSONObject().put("provider", "torbox")
                    .put("username", d.optString("email", "Connected"))
                    .put("plan", "Plan " + d.optInt("plan", 1));
        }
        throw new Exception("Unsupported Debrid provider.");
    }

    private JSONObject checkAndroidDebridInstant(String provider, String apiKey, JSONArray hashes) {
        JSONObject out = new JSONObject();
        if (apiKey == null || apiKey.trim().isEmpty() || hashes == null || hashes.length() == 0) return out;
        String key = apiKey.trim();
        List<String> list = new ArrayList<>();
        for (int i = 0; i < hashes.length() && list.size() < 40; i++) {
            String h = hashes.optString(i, "").toLowerCase(Locale.US);
            if (h.matches("[a-f0-9]{40}")) list.add(h);
        }
        if (list.isEmpty()) return out;
        try {
            if ("realdebrid".equals(provider)) {
                String joined = String.join("/", list);
                JSONObject data = new JSONObject(httpGetAuth("https://api.real-debrid.com/rest/1.0/torrents/instantAvailability/" + joined, key));
                for (String h : list) {
                    JSONObject entry = data.optJSONObject(h);
                    if (entry != null && entry.optJSONArray("rd") != null && entry.getJSONArray("rd").length() > 0) {
                        out.put(h, true);
                    }
                }
            } else if ("torbox".equals(provider)) {
                String joined = String.join(",", list);
                JSONObject data = new JSONObject(httpGetAuth("https://api.torbox.app/v1/api/torrents/checkcached?hash=" + URLEncoder.encode(joined, "UTF-8") + "&format=object", key));
                JSONObject map = data.optJSONObject("data");
                if (map != null) {
                    Iterator<String> it = map.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        if (!map.isNull(k)) out.put(k.toLowerCase(Locale.US), true);
                    }
                }
            }
        } catch (Exception ignored) { }
        return out;
    }

    private JSONObject resolveAndroidDebrid(String provider, String apiKey, String source) throws Exception {
        String key = apiKey.trim();
        if (!source.toLowerCase(Locale.US).startsWith("magnet:")) return null;
        if ("realdebrid".equals(provider)) {
            emitJsStatus("Sending to Real-Debrid...");
            JSONObject added = new JSONObject(httpPostFormAuth("https://api.real-debrid.com/rest/1.0/torrents/addMagnet", key,
                    "magnet=" + URLEncoder.encode(source, "UTF-8")));
            String tid = added.optString("id", "");
            if (tid.isEmpty()) throw new Exception("No torrent ID from Real-Debrid");
            JSONObject info = new JSONObject(httpGetAuth("https://api.real-debrid.com/rest/1.0/torrents/info/" + tid, key));
            JSONArray files = info.optJSONArray("files");
            String fileSel = "all";
            long bestBytes = -1;
            if (files != null) {
                for (int i = 0; i < files.length(); i++) {
                    JSONObject f = files.getJSONObject(i);
                    String p = f.optString("path", "").toLowerCase(Locale.US);
                    if (p.matches(".*\\.(mp4|mkv|webm|avi|mov|m4v|ts)$") && f.optLong("bytes") > bestBytes) {
                        bestBytes = f.optLong("bytes");
                        fileSel = String.valueOf(f.optInt("id"));
                    }
                }
            }
            httpPostFormAuth("https://api.real-debrid.com/rest/1.0/torrents/selectFiles/" + tid, key, "files=" + fileSel);
            for (int i = 0; i < 10; i++) {
                info = new JSONObject(httpGetAuth("https://api.real-debrid.com/rest/1.0/torrents/info/" + tid, key));
                if ("downloaded".equals(info.optString("status")) && info.optJSONArray("links") != null && info.getJSONArray("links").length() > 0) break;
                Thread.sleep(1000);
            }
            JSONArray links = info.optJSONArray("links");
            if (links == null || links.length() == 0) throw new Exception("Not cached on Real-Debrid");
            JSONObject unres = new JSONObject(httpPostFormAuth("https://api.real-debrid.com/rest/1.0/unrestrict/link", key,
                    "link=" + URLEncoder.encode(links.getString(0), "UTF-8")));
            String dl = unres.optString("download", "");
            if (dl.isEmpty()) throw new Exception("Unrestrict failed");
            return new JSONObject()
                    .put("name", unres.optString("filename", "Real-Debrid Stream"))
                    .put("size", unres.optLong("filesize", 0))
                    .put("duration", 0)
                    .put("directUrl", dl)
                    .put("fileUrl", dl)
                    .put("streamUrl", dl)
                    .put("downloadUrl", dl)
                    .put("isDebrid", true)
                    .put("modeLabel", "Real-Debrid HTTPS (Instant)")
                    .put("audioTracks", new JSONArray())
                    .put("subtitles", new JSONArray());
        } else if ("torbox".equals(provider)) {
            emitJsStatus("Sending to TorBox...");
            JSONObject created = new JSONObject(httpPostFormAuth("https://api.torbox.app/v1/api/torrents/createtorrent", key,
                    "magnet=" + URLEncoder.encode(source, "UTF-8") + "&seed=1&allow_zip=false"));
            JSONObject cd = created.optJSONObject("data");
            int tid = cd != null ? cd.optInt("torrent_id", cd.optInt("id", -1)) : -1;
            if (tid < 0) throw new Exception("No torrent ID from TorBox");
            JSONObject targetFile = null;
            for (int i = 0; i < 10; i++) {
                JSONObject list = new JSONObject(httpGetAuth("https://api.torbox.app/v1/api/torrents/mylist?id=" + tid + "&bypass_cache=true", key));
                JSONObject item = list.optJSONObject("data");
                if (item == null && list.optJSONArray("data") != null && list.getJSONArray("data").length() > 0) {
                    item = list.getJSONArray("data").getJSONObject(0);
                }
                if (item != null && (item.optBoolean("download_finished") || item.optBoolean("cached"))) {
                    JSONArray files = item.optJSONArray("files");
                    long bestSz = -1;
                    if (files != null) {
                        for (int k = 0; k < files.length(); k++) {
                            JSONObject f = files.getJSONObject(k);
                            String fn = f.optString("name", f.optString("short_name", "")).toLowerCase(Locale.US);
                            if (fn.matches(".*\\.(mp4|mkv|webm|avi|mov|m4v|ts)$") && f.optLong("size") > bestSz) {
                                bestSz = f.optLong("size");
                                targetFile = f;
                            }
                        }
                    }
                    if (targetFile != null) break;
                }
                Thread.sleep(1000);
            }
            if (targetFile == null) throw new Exception("Not cached on TorBox");
            JSONObject dl = new JSONObject(httpGetAuth("https://api.torbox.app/v1/api/torrents/requestdl?token="
                    + URLEncoder.encode(key, "UTF-8") + "&torrent_id=" + tid + "&file_id=" + targetFile.optInt("id") + "&zip_link=false", key));
            String url = dl.optString("data", "");
            if (url.isEmpty()) throw new Exception("TorBox link failed");
            return new JSONObject()
                    .put("name", targetFile.optString("short_name", "TorBox Stream"))
                    .put("size", targetFile.optLong("size", 0))
                    .put("duration", 0)
                    .put("directUrl", url)
                    .put("fileUrl", url)
                    .put("streamUrl", url)
                    .put("downloadUrl", url)
                    .put("isDebrid", true)
                    .put("modeLabel", "TorBox HTTPS (Instant)")
                    .put("audioTracks", new JSONArray())
                    .put("subtitles", new JSONArray());
        }
        return null;
    }

    // ---------- Native Torrent Engine (libtorrent4j + Foreground Service) ----------

    private synchronized void ensureLtSession() {
        if (ltSession == null) {
            ltSession = new SessionManager();
            SettingsPack sp = SettingsPack.defaultSettings();
            sp.setEnableDht(true);
            sp.connectionsLimit(60);
            ltSession.start(new SessionParams(sp));
        }
    }

    private void stopNativeTorrent() {
        synchronized (torrentLock) { stopNativeTorrentLocked(); }
    }

    private void stopNativeTorrentLocked() {
        if (activeHandle != null && ltSession != null) {
            try { ltSession.remove(activeHandle); } catch (Exception ignored) { }
            activeHandle = null;
        }
        activeVideoFile = null;
        activeVideoSize = 0;
        activePieceLength = 0;
        activeFirstPiece = 0;
        activeLastPiece = 0;
        activeSubFiles.clear();
        TorrentForegroundService.stop(this);
        if (cacheLimitGb <= 0) deleteDir(cacheDir);
        else pruneCache(null);
    }

    private JSONObject startNativeTorrent(String source, String title, JSONObject debrid) throws Exception {
        final int sid = ++streamSessionId;
        synchronized (torrentLock) {
            if (sid != streamSessionId) throw new Exception("Cancelled");
            return startNativeTorrentLocked(sid, source, title, debrid);
        }
    }

    private JSONObject startNativeTorrentLocked(int sid, String source, String title, JSONObject debrid) throws Exception {
        stopNativeTorrentLocked();
        activeStreamTitle = (title != null && !title.isEmpty()) ? title : "StreamLite";

        // Any web link: direct video file or HLS playlist plays straight in ExoPlayer (no torrent engine needed).
        if (source.toLowerCase(Locale.US).startsWith("http")) {
            String kind = sniffUrlKind(source);
            if ("media".equals(kind) || "hls".equals(kind)) {
                String nm = source;
                try { nm = java.net.URLDecoder.decode(Uri.parse(source).getLastPathSegment() == null ? Uri.parse(source).getHost() : Uri.parse(source).getLastPathSegment(), "UTF-8"); } catch (Exception ignored) { }
                return new JSONObject()
                        .put("name", (title != null && !title.isEmpty()) ? title : nm)
                        .put("size", 0)
                        .put("duration", 0)
                        .put("directUrl", source)
                        .put("fileUrl", source)
                        .put("streamUrl", source)
                        .put("downloadUrl", source)
                        .put("isDebrid", true)
                        .put("modeLabel", "hls".equals(kind) ? "Web stream (HLS)" : "Direct link")
                        .put("audioTracks", new JSONArray())
                        .put("subtitles", new JSONArray());
            }
            if ("page".equals(kind)) {
                throw new Exception("That is a web page, not a video file. Page links (YouTube, Vimeo…) work in the PC app or PC Remote mode; here paste a direct video or .m3u8 link.");
            }
        }

        // Optional Debrid instant HTTPS stream
        if (debrid != null) {
            String prov = debrid.optString("provider", "none");
            String key = debrid.optString("apiKey", "");
            if (!"none".equals(prov) && !key.isEmpty()) {
                try {
                    JSONObject res = resolveAndroidDebrid(prov, key, source);
                    if (sid != streamSessionId) throw new Exception("Cancelled");
                    if (res != null) return res;
                } catch (Exception e) {
                    if (sid != streamSessionId) throw new Exception("Cancelled");
                    emitJsStatus("Debrid fallback — switching to P2P...");
                }
            }
        }

        if (!cacheDir.exists()) cacheDir.mkdirs();
        ensureLtSession();
        TorrentForegroundService.start(this, activeStreamTitle, "Connecting to peers...");

        if (source.toLowerCase(Locale.US).startsWith("magnet:") && !source.contains("&tr=")) {
            source = source + EXTRA_TRACKERS;
        }

        emitJsStatus("Finding peers & fetching metadata...");
        byte[] torrentBytes;
        if (source.toLowerCase(Locale.US).startsWith("magnet:")) {
            torrentBytes = ltSession.fetchMagnet(source, 40, cacheDir);
        } else {
            torrentBytes = httpGetBytes(source);
        }
        if (sid != streamSessionId) throw new Exception("Cancelled");
        if (torrentBytes == null || torrentBytes.length == 0) {
            TorrentForegroundService.stop(this);
            throw new Exception("No peers responded. Try another stream with more seeders.");
        }

        TorrentInfo ti = TorrentInfo.bdecode(torrentBytes);
        int numFiles = ti.numFiles();
        int bestIdx = -1;
        long bestSize = -1;
        List<Integer> subIndices = new ArrayList<>();
        Priority[] prios = Priority.array(Priority.IGNORE, numFiles);

        for (int i = 0; i < numFiles; i++) {
            String name = ti.files().fileName(i).toLowerCase(Locale.US);
            long size = ti.files().fileSize(i);
            if (name.endsWith(".mp4") || name.endsWith(".mkv") || name.endsWith(".webm") || name.endsWith(".avi") || name.endsWith(".mov") || name.endsWith(".m4v") || name.endsWith(".ts")) {
                if (size > bestSize) { bestSize = size; bestIdx = i; }
            } else if (name.endsWith(".srt") || name.endsWith(".vtt")) {
                subIndices.add(i);
            }
        }
        if (bestIdx < 0) {
            TorrentForegroundService.stop(this);
            throw new Exception("No playable video file found in this torrent.");
        }

        prios[bestIdx] = Priority.TOP_PRIORITY;
        for (int sIdx : subIndices) prios[sIdx] = Priority.TOP_PRIORITY;

        File targetDir = cacheLimitGb > 0 ? new File(cacheDir, ti.infoHash().toHex().substring(0, 16)) : cacheDir;
        if (!targetDir.exists()) targetDir.mkdirs();

        ltSession.download(ti, targetDir, null, prios, null, TorrentFlags.SEQUENTIAL_DOWNLOAD);
        // download() is asynchronous: the handle appears a moment later, so wait for it.
        TorrentHandle th = null;
        long handleDeadline = System.currentTimeMillis() + 8000;
        while (th == null && sid == streamSessionId && System.currentTimeMillis() < handleDeadline) {
            th = ltSession.find(ti.infoHash());
            if (th == null) Thread.sleep(50);
        }
        if (sid != streamSessionId) throw new Exception("Cancelled");
        if (th == null) throw new Exception("Torrent engine did not start. Try again.");
        activeHandle = th;

        int pieceLen = Math.max(1, ti.pieceLength());
        long fileOffset = 0;
        for (int i = 0; i < bestIdx; i++) fileOffset += ti.files().fileSize(i);
        int firstPiece = (int) (fileOffset / pieceLen);
        int lastPiece = (int) Math.min(ti.numPieces() - 1, (fileOffset + bestSize - 1) / pieceLen);

        activeFileOffset = fileOffset;
        activeMime = mimeFor(ti.files().fileName(bestIdx));
        activePieceLength = pieceLen;
        activeFirstPiece = firstPiece;
        activeLastPiece = lastPiece;
        activeVideoSize = bestSize;
        activeVideoFile = new File(targetDir, ti.files().filePath(bestIdx));

        if (th != null) {
            th.resume();
            int headPieces = Math.max(3, (int) Math.min(40, (6L * 1024 * 1024) / pieceLen));
            int tailPieces = Math.max(2, (int) Math.min(20, (3L * 1024 * 1024) / pieceLen));
            for (int p = firstPiece; p <= Math.min(lastPiece, firstPiece + headPieces); p++) {
                th.piecePriority(p, Priority.TOP_PRIORITY);
                th.setPieceDeadline(p, (p - firstPiece) * 120);
            }
            for (int p = Math.max(firstPiece, lastPiece - tailPieces); p <= lastPiece; p++) {
                th.piecePriority(p, Priority.TOP_PRIORITY);
                th.setPieceDeadline(p, 800 + (lastPiece - p) * 120);
            }
        }

        activeSubFiles.clear();
        JSONArray subArr = new JSONArray();
        for (int i = 0; i < subIndices.size(); i++) {
            int sIdx = subIndices.get(i);
            File sf = new File(targetDir, ti.files().filePath(sIdx));
            activeSubFiles.add(sf);
            subArr.put(new JSONObject()
                    .put("id", "tor_" + i)
                    .put("lang", "EXT")
                    .put("label", ti.files().fileName(sIdx))
                    .put("url", "http://127.0.0.1:" + httpPort + "/sub/" + i));
        }

        emitJsStatus("Buffering video header...");
        long deadline = System.currentTimeMillis() + 60000;
        while (sid == streamSessionId && System.currentTimeMillis() < deadline) {
            emitJsStats(th);
            boolean ready = th.havePiece(firstPiece) && (firstPiece == lastPiece || th.havePiece(firstPiece + 1));
            if (ready) break;
            Thread.sleep(150);
        }

        String fileUrl = "http://127.0.0.1:" + httpPort + "/video";
        return new JSONObject()
                .put("name", ti.files().fileName(bestIdx))
                .put("size", bestSize)
                .put("duration", 0)
                .put("directUrl", fileUrl)
                .put("fileUrl", fileUrl)
                .put("streamUrl", fileUrl)
                .put("downloadUrl", fileUrl)
                .put("modeLabel", "Android Native Stream")
                .put("audioTracks", new JSONArray())
                .put("subtitles", subArr);
    }

    // ---------- Android Direct Provider Search ----------

    private JSONArray performAndroidSearch(String provider, String query) throws Exception {
        if (query == null || query.trim().isEmpty()) return new JSONArray();
        final String q = query.trim();
        final boolean all = provider == null || provider.isEmpty() || "all".equals(provider);
        List<String> ids = new ArrayList<>();
        if (all) ids.addAll(Arrays.asList("yts", "apibay", "knaben", "torrentio")); else ids.add(provider);

        // Run every source in parallel; wait at most ~7s and keep whatever arrived (no more slow sequential waiting).
        List<Future<JSONArray>> futures = new ArrayList<>();
        for (final String id : ids) {
            futures.add(bg.submit((Callable<JSONArray>) () -> {
                try { return searchOneProvider(id, q); } catch (Exception e) { return new JSONArray(); }
            }));
        }
        Map<String, JSONObject> dedup = new LinkedHashMap<>();
        List<JSONObject> extra = new ArrayList<>();
        long hardDeadline = System.currentTimeMillis() + 7000;
        long softDeadline = Long.MAX_VALUE;
        int done = 0;
        boolean[] taken = new boolean[futures.size()];
        while (done < futures.size() && System.currentTimeMillis() < Math.min(hardDeadline, softDeadline)) {
            for (int i = 0; i < futures.size(); i++) {
                if (taken[i] || !futures.get(i).isDone()) continue;
                taken[i] = true;
                done++;
                try {
                    JSONArray arr = futures.get(i).get();
                    for (int k = 0; k < arr.length(); k++) {
                        JSONObject it = arr.getJSONObject(k);
                        String link = it.optString("link", "");
                        java.util.regex.Matcher hm = Pattern.compile("btih:([a-fA-F0-9]{40})").matcher(link);
                        String hash = hm.find() ? hm.group(1).toLowerCase(Locale.US) : "";
                        if (hash.isEmpty()) { extra.add(it); continue; }
                        JSONObject prev = dedup.get(hash);
                        if (prev == null || it.optInt("seeders", 0) > prev.optInt("seeders", 0)) dedup.put(hash, it);
                    }
                } catch (Exception ignored) { }
                // once something is in, give the slower sources only 1.5 more seconds
                if (!dedup.isEmpty() && softDeadline == Long.MAX_VALUE) softDeadline = System.currentTimeMillis() + 1500;
            }
            if (done < futures.size()) Thread.sleep(40);
        }
        for (Future<JSONArray> f : futures) if (!f.isDone()) f.cancel(true);
        List<JSONObject> merged = new ArrayList<>(dedup.values());
        merged.addAll(extra);
        Collections.sort(merged, (a, b) -> Integer.compare(b.optInt("seeders", 0), a.optInt("seeders", 0)));
        if (merged.isEmpty()) throw new Exception("No results. Check your internet connection or try another title.");
        return new JSONArray(merged);
    }

    private JSONArray searchOneProvider(String provider, String query) throws Exception {
        Map<String, JSONObject> dedup = new LinkedHashMap<>();
        List<JSONObject> extra = new ArrayList<>();
        boolean all = false;

        if (all || "yts".equals(provider)) {
            for (String mirror : new String[]{"https://yts.mx", "https://yts.lt", "https://yts.ag"}) {
                try {
                    String raw = httpGet(mirror + "/api/v2/list_movies.json?query_term=" + URLEncoder.encode(query, "UTF-8") + "&limit=25&sort_by=seeds");
                    JSONObject j = new JSONObject(raw);
                    JSONArray movies = j.optJSONObject("data") != null ? j.getJSONObject("data").optJSONArray("movies") : null;
                    if (movies != null) {
                        for (int i = 0; i < movies.length(); i++) {
                            JSONObject m = movies.getJSONObject(i);
                            JSONArray tors = m.optJSONArray("torrents");
                            if (tors == null) continue;
                            for (int k = 0; k < tors.length(); k++) {
                                JSONObject t = tors.getJSONObject(k);
                                String hash = t.optString("hash", "").toLowerCase(Locale.US);
                                if (hash.isEmpty()) continue;
                                String title = m.optString("title_long", m.optString("title")) + " [" + t.optString("quality") + "] [YTS]";
                                JSONObject item = makeItem("YTS", title, t.optLong("size_bytes"), t.optInt("seeds"), t.optInt("peers"),
                                        "magnet:?xt=urn:btih:" + hash + "&dn=" + URLEncoder.encode(title, "UTF-8") + EXTRA_TRACKERS);
                                dedup.put(hash, item);
                            }
                        }
                    }
                    break;
                } catch (Exception ignored) { }
            }
        }

        if (all || "apibay".equals(provider)) {
            try {
                String raw = httpGet("https://apibay.org/q.php?q=" + URLEncoder.encode(query, "UTF-8") + "&cat=200");
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length() && i < 40; i++) {
                    JSONObject r = arr.getJSONObject(i);
                    String hash = r.optString("info_hash", "").toLowerCase(Locale.US);
                    if (hash.isEmpty() || hash.matches("0+")) continue;
                    String title = r.optString("name", "Video");
                    JSONObject item = makeItem("apibay", title, r.optLong("size"), r.optInt("seeders"), r.optInt("leechers"),
                            "magnet:?xt=urn:btih:" + hash + "&dn=" + URLEncoder.encode(title, "UTF-8") + EXTRA_TRACKERS);
                    if (!dedup.containsKey(hash)) dedup.put(hash, item);
                }
            } catch (Exception ignored) { }
        }

        if (all || "knaben".equals(provider)) {
            try {
                JSONObject req = new JSONObject().put("search_field", "title").put("query", query)
                        .put("order_by", "seeders").put("order_direction", "desc").put("size", 40);
                String raw = httpPostJson("https://api.knaben.org/v1", req.toString());
                JSONArray hits = new JSONObject(raw).optJSONArray("hits");
                if (hits != null) {
                    for (int i = 0; i < hits.length(); i++) {
                        JSONObject h = hits.getJSONObject(i);
                        String link = h.optString("magnetUrl", "");
                        if (link.isEmpty()) continue;
                        String hash = h.optString("hash", "").toLowerCase(Locale.US);
                        JSONObject item = makeItem("Knaben", h.optString("title", "Video"), h.optLong("bytes"), h.optInt("seeders"), h.optInt("peers"), link);
                        if (!hash.isEmpty() && !dedup.containsKey(hash)) dedup.put(hash, item);
                        else if (hash.isEmpty()) extra.add(item);
                    }
                }
            } catch (Exception ignored) { }
        }

        if (all || "torrentio".equals(provider)) {
            try {
                Matcher seM = Pattern.compile("(?i)\\bS(\\d{1,2})E(\\d{1,2})\\b").matcher(query);
                boolean isSeries = seM.find();
                String cleaned = query.replaceAll("(?i)\\s+S\\d+E\\d+.*", "").trim();
                String imdb = resolveImdbId(cleaned, isSeries ? "series" : "movie");
                if (imdb != null) {
                    String type = isSeries ? "series" : "movie";
                    String tioId = isSeries ? (imdb + ":" + Integer.parseInt(seM.group(1)) + ":" + Integer.parseInt(seM.group(2))) : imdb;
                    String raw = httpGet("https://torrentio.strem.fun/sort=seeders/stream/" + type + "/" + URLEncoder.encode(tioId, "UTF-8") + ".json");
                    JSONArray streams = new JSONObject(raw).optJSONArray("streams");
                    if (streams != null) {
                        for (int i = 0; i < streams.length() && i < 30; i++) {
                            JSONObject s = streams.getJSONObject(i);
                            String hash = s.optString("infoHash", "").toLowerCase(Locale.US);
                            if (hash.isEmpty()) continue;
                            String title = s.optString("title", s.optString("name", "Stream")).split("\n")[0].trim();
                            int seeds = 0;
                            Matcher sm = Pattern.compile("👤\\s*(\\d+)").matcher(s.optString("title", ""));
                            if (sm.find()) seeds = Integer.parseInt(sm.group(1));
                            String link = "magnet:?xt=urn:btih:" + hash + "&dn=" + URLEncoder.encode(title, "UTF-8") + EXTRA_TRACKERS;
                            if (!dedup.containsKey(hash)) dedup.put(hash, makeItem("Torrentio", title, 0, seeds, 0, link));
                        }
                    }
                }
            } catch (Exception ignored) { }
        }

        List<JSONObject> merged = new ArrayList<>(dedup.values());
        merged.addAll(extra);
        Collections.sort(merged, (a, b) -> Integer.compare(b.optInt("seeders", 0), a.optInt("seeders", 0)));
        return new JSONArray(merged);
    }

    private String resolveImdbId(String cleaned, String type) {
        try {
            String raw = httpGet("https://v3-cinemeta.strem.io/catalog/" + type + "/top/search=" + URLEncoder.encode(cleaned, "UTF-8") + ".json");
            JSONArray metas = new JSONObject(raw).optJSONArray("metas");
            if (metas != null && metas.length() > 0) return metas.getJSONObject(0).optString("imdb_id", null);
        } catch (Exception ignored) { }
        return null;
    }

    private JSONObject makeItem(String prov, String title, long size, int seeds, int leech, String link) throws Exception {
        String q = "Unknown";
        Matcher m = Pattern.compile("\\b(2160p|1080p|720p|480p|4k)\\b", Pattern.CASE_INSENSITIVE).matcher(title);
        if (m.find()) q = m.group(1).equalsIgnoreCase("4k") ? "2160p" : m.group(1).toLowerCase(Locale.US);
        JSONArray langs = new JSONArray();
        if (title.matches("(?i).*\\b(multi|dual)\\b.*")) langs.put("Multi");
        if (title.matches("(?i).*\\b(rus|russian|ru)\\b.*")) langs.put("RU");
        if (title.matches("(?i).*\\b(uzb|uzbek)\\b.*")) langs.put("UZ");
        if (langs.length() == 0) langs.put("EN");
        return new JSONObject()
                .put("providerLabel", prov)
                .put("title", title)
                .put("size", size)
                .put("seeders", seeds)
                .put("leechers", leech)
                .put("quality", q)
                .put("languages", langs)
                .put("link", link);
    }

    private JSONArray searchOnlineSubs(String query) throws Exception {
        JSONArray out = new JSONArray();
        String cleaned = query.replaceAll("[._]", " ").replaceAll("(?i)\\b(2160p|1080p|720p|480p|4k|web-?dl|webrip|bluray|x264|x265|hevc)\\b.*", "").trim();
        String imdb = resolveImdbId(cleaned, "movie");
        if (imdb == null) imdb = resolveImdbId(cleaned, "series");
        if (imdb == null) return out;
        try {
            String raw = httpGet("https://sub.wyzie.ru/search?id=" + URLEncoder.encode(imdb, "UTF-8"));
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length() && i < 20; i++) {
                JSONObject s = arr.getJSONObject(i);
                out.put(new JSONObject().put("id", "wy_" + i).put("lang", s.optString("language", "en"))
                        .put("label", s.optString("display", s.optString("language", "Sub")))
                        .put("url", s.optString("url")));
            }
        } catch (Exception ignored) { }
        return out;
    }

    // ---------- Helpers ----------

    private String fmtSpeed(int bytesPerSec) {
        if (bytesPerSec < 1024) return bytesPerSec + " B/s";
        if (bytesPerSec < 1024 * 1024) return String.format(Locale.US, "%.0f KB/s", bytesPerSec / 1024.0);
        return String.format(Locale.US, "%.2f MB/s", bytesPerSec / (1024.0 * 1024.0));
    }

    private long dirSize(File dir) {
        if (dir == null || !dir.exists()) return 0;
        if (dir.isFile()) return dir.length();
        long sum = 0;
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) sum += dirSize(f);
        return sum;
    }

    private void pruneCache(String keepName) {
        if (cacheLimitGb <= 0 || cacheDir == null || !cacheDir.exists()) return;
        long maxBytes = (long) cacheLimitGb * 1024L * 1024L * 1024L;
        File[] entries = cacheDir.listFiles();
        if (entries == null) return;
        long total = dirSize(cacheDir);
        if (total <= maxBytes) return;
        Arrays.sort(entries, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (File e : entries) {
            if (total <= maxBytes) break;
            if (keepName != null && keepName.equals(e.getName())) continue;
            long sz = dirSize(e);
            deleteDir(e);
            total -= sz;
        }
    }

    private String readSubAsVtt(File f) throws Exception {
        byte[] b = java.nio.file.Files.readAllBytes(f.toPath());
        String s = new String(b, StandardCharsets.UTF_8);
        return f.getName().toLowerCase(Locale.US).endsWith(".vtt") ? s : srtToVtt(s);
    }

    private String srtToVtt(String srt) {
        return "WEBVTT\n\n" + srt.replace("\uFEFF", "").replace("\r\n", "\n").replaceAll("(\\d{2}:\\d{2}:\\d{2}),(\\d{3})", "$1.$2");
    }

    private String httpGet(String urlStr) throws Exception {
        return new String(httpGetBytes(urlStr), StandardCharsets.UTF_8);
    }

    private String httpGetAuth(String urlStr, String token) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(12000);
        c.setRequestProperty("Authorization", "Bearer " + token);
        c.setRequestProperty("User-Agent", "StreamLite/2.0");
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private String httpPostFormAuth(String urlStr, String token, String formBody) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setRequestProperty("Authorization", "Bearer " + token);
        c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        c.setRequestProperty("User-Agent", "StreamLite/2.0");
        try (OutputStream os = c.getOutputStream()) {
            os.write(formBody.getBytes(StandardCharsets.UTF_8));
        }
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /** "torrent" | "media" | "hls" | "page" — one tiny ranged request tells us what a link really is. */
    private String sniffUrlKind(String urlStr) {
        String lower = urlStr.toLowerCase(Locale.US);
        String path = lower.split("[?#]")[0];
        if (path.endsWith(".torrent")) return "torrent";
        if (path.endsWith(".m3u8")) return "hls";
        boolean mediaExt = path.matches(".*\\.(mp4|m4v|mkv|webm|mov|avi|ts|3gp|mp3|m4a|aac|ogg|opus|flac)$");
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
            c.setConnectTimeout(6000);
            c.setReadTimeout(8000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) StreamLite/2.4");
            c.setRequestProperty("Range", "bytes=0-1023");
            String ct = String.valueOf(c.getContentType()).toLowerCase(Locale.US);
            String fin = c.getURL().toString().toLowerCase(Locale.US).split("[?#]")[0];
            c.disconnect();
            if (ct.contains("bittorrent") || fin.endsWith(".torrent")) return "torrent";
            if (ct.contains("mpegurl") || fin.endsWith(".m3u8")) return "hls";
            if (ct.startsWith("video/") || ct.startsWith("audio/")) return "media";
            if (ct.contains("octet-stream") && (mediaExt || fin.matches(".*\\.(mp4|m4v|mkv|webm|mov|avi|ts)$"))) return "media";
            if (ct.contains("text/html") || ct.contains("xhtml")) return "page";
            return mediaExt ? "media" : "page";
        } catch (Exception e) {
            return mediaExt ? "media" : "torrent";   // unreachable check: keep the old behaviour for odd .torrent links
        }
    }

    private byte[] httpGetBytes(String urlStr) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
        c.setConnectTimeout(5000);
        c.setReadTimeout(8000);
        c.setRequestProperty("User-Agent", "StreamLite/2.0");
        c.setRequestProperty("Accept-Encoding", "gzip");
        try (InputStream raw = c.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            InputStream in = "gzip".equalsIgnoreCase(c.getContentEncoding()) ? new java.util.zip.GZIPInputStream(raw) : raw;
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    private String httpPostJson(String urlStr, String body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setConnectTimeout(5000);
        c.setReadTimeout(8000);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("User-Agent", "StreamLite/2.0");
        try (OutputStream os = c.getOutputStream()) {
            os.write(body.getBytes(StandardCharsets.UTF_8));
        }
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private void deleteDir(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) deleteDir(f);
        dir.delete();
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

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (exoPlayer != null && event.getAction() == KeyEvent.ACTION_DOWN) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                if (exoPlayer.isPlaying()) exoPlayer.pause(); else exoPlayer.play();
                return true;
            } else if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) {
                exoPlayer.seekTo(exoPlayer.getCurrentPosition() + 10000);
                return true;
            } else if (code == KeyEvent.KEYCODE_MEDIA_REWIND) {
                exoPlayer.seekTo(Math.max(0, exoPlayer.getCurrentPosition() - 10000));
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onBackPressed() {
        if (nativePlayerWrap != null) {
            closeExoPlayer(true);
            return;
        }
        if (customView != null) {
            web.getWebChromeClient().onHideCustomView();
            return;
        }
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript(
                "(function(){var d=document.getElementById('detailPage');"
                        + "if(d&&!d.classList.contains('hidden')){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return 'handled';}"
                        + "var p=document.getElementById('player');"
                        + "if(p&&!p.classList.contains('hidden')){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return 'handled';}"
                        + "return 'exit';})()",
                value -> { if (value != null && value.contains("exit")) finish(); });
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= 26 && exoPlayer != null && exoPlayer.isPlaying()) {
            try {
                enterPictureInPictureMode(new android.app.PictureInPictureParams.Builder().build());
            } catch (Exception ignored) { }
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        boolean inPip = Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
        if (exoPlayer != null && !inPip) exoPlayer.pause();
        if (web != null && !inPip) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        running = false;
        TorrentForegroundService.setOnStopCallback(null);
        closeExoPlayer(false);
        stopNativeTorrent();
        if (ltSession != null) try { ltSession.stop(); } catch (Exception ignored) { }
        if (httpServer != null) try { httpServer.close(); } catch (Exception ignored) { }
        destroyWeb();
        ticker.shutdownNow();
        bg.shutdownNow();
        super.onDestroy();
    }
}
