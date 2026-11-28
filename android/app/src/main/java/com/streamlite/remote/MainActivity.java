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

import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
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
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final String PREFS = "streamlite";
    private static final String KEY_URL = "server_url";
    private static final String STANDALONE_URL = "file:///android_asset/www/index.html";
    private static final String EXTRA_TRACKERS =
            "&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce"
            + "&tr=udp%3A%2F%2Fopen.tracker.cl%3A1337%2Fannounce"
            + "&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce"
            + "&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce"
            + "&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce"
            + "&tr=udp%3A%2F%2Ftracker.openbittorrent.com%3A6969%2Fannounce";

    private SharedPreferences prefs;
    private WebView web;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;

    private FrameLayout nativePlayerWrap;
    private PlayerView playerView;
    private ExoPlayer exoPlayer;

    private final ExecutorService bg = Executors.newCachedThreadPool();
    private SessionManager ltSession;
    private volatile TorrentHandle activeHandle;
    private volatile File activeVideoFile;
    private volatile long activeVideoSize = 0;
    private volatile int activeFirstPiece = 0;
    private volatile int activeLastPiece = 0;
    private volatile int activePieceLength = 0;
    private final List<File> activeSubFiles = new ArrayList<>();
    private File cacheDir;
    private ServerSocket httpServer;
    private int httpPort = 0;
    private volatile boolean running = true;
    private volatile int streamSessionId = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        cacheDir = new File(getCacheDir(), "streamlite-torrents");
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0c0c10"));
        setContentView(root);

        startHttpServer();

        String saved = prefs.getString(KEY_URL, "");
        if (!saved.isEmpty()) {
            showWeb(saved, false);
        } else {
            showWeb(STANDALONE_URL, true);
        }
    }

    // ---------- Local Piece-Aware HTTP Range Server ----------

    private void startHttpServer() {
        bg.execute(() -> {
            try {
                httpServer = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
                httpPort = httpServer.getLocalPort();
                while (running && !httpServer.isClosed()) {
                    final Socket client = httpServer.accept();
                    bg.execute(() -> handleHttpClient(client));
                }
            } catch (Exception ignored) { }
        });
    }

    private void waitForPiece(int piece, int sid) {
        TorrentHandle th = activeHandle;
        if (th == null || activePieceLength <= 0) return;
        try {
            if (!th.havePiece(piece)) {
                th.piecePriority(piece, Priority.TOP_PRIORITY);
                th.setPieceDeadline(piece, 0);
                long deadline = System.currentTimeMillis() + 25000;
                while (running && sid == streamSessionId && System.currentTimeMillis() < deadline) {
                    if (th.havePiece(piece)) break;
                    Thread.sleep(150);
                }
            }
        } catch (Exception ignored) { }
    }

    private void handleHttpClient(Socket client) {
        try (Socket s = client) {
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
            OutputStream out = s.getOutputStream();

            if (path.startsWith("/sub/")) {
                int idx = Integer.parseInt(path.substring(5));
                if (idx < 0 || idx >= activeSubFiles.size()) {
                    out.write("HTTP/1.1 404 Not Found\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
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
            if (f == null || !f.exists() || total <= 0 || !path.startsWith("/video")) {
                out.write("HTTP/1.1 404 Not Found\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                return;
            }

            long start = 0;
            long end = total - 1;
            int status = 200;
            if (rangeHdr != null && rangeHdr.startsWith("bytes=")) {
                String[] r = rangeHdr.substring(6).split("-", -1);
                if (!r[0].isEmpty()) start = Long.parseLong(r[0]);
                if (r.length > 1 && !r[1].isEmpty()) end = Math.min(Long.parseLong(r[1]), total - 1);
                status = 206;
            }
            if (start > end || start >= total) {
                out.write(("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */" + total + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                return;
            }

            long len = end - start + 1;
            StringBuilder hdr = new StringBuilder();
            hdr.append("HTTP/1.1 ").append(status == 206 ? "206 Partial Content" : "200 OK").append("\r\n");
            hdr.append("Content-Type: video/mp4\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\n");
            if (status == 206) hdr.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(total).append("\r\n");
            hdr.append("Content-Length: ").append(len).append("\r\nConnection: close\r\n\r\n");
            out.write(hdr.toString().getBytes(StandardCharsets.US_ASCII));
            if ("HEAD".equalsIgnoreCase(method)) { out.flush(); return; }

            int sid = streamSessionId;
            try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
                long pos = start;
                long left = len;
                byte[] buf = new byte[65536];
                while (left > 0 && running && sid == streamSessionId) {
                    if (activePieceLength > 0) {
                        int piece = Math.min(activeLastPiece, activeFirstPiece + (int) (pos / activePieceLength));
                        waitForPiece(piece, sid);
                    }
                    raf.seek(pos);
                    int toRead = (int) Math.min(buf.length, left);
                    int n = raf.read(buf, 0, toRead);
                    if (n <= 0) {
                        Thread.sleep(150);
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
        help.setText("Paste the Phone access link from your PC StreamLite app, or switch back to Standalone mode to stream directly on this phone.");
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
    }

    // ---------- Native Media3 ExoPlayer Overlay ----------

    private void openExoPlayer(String streamUrl, String title, String quality, JSONArray subs) {
        closeExoPlayer(false);
        setFullscreenUi(true);

        nativePlayerWrap = new FrameLayout(this);
        nativePlayerWrap.setBackgroundColor(Color.BLACK);

        playerView = new PlayerView(this);
        playerView.setUseController(true);
        playerView.setShowSubtitleButton(true);
        nativePlayerWrap.addView(playerView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout topActions = new LinearLayout(this);
        topActions.setOrientation(LinearLayout.HORIZONTAL);
        topActions.setPadding(dp(12), dp(12), dp(12), dp(12));

        Button backBtn = new Button(this);
        backBtn.setText("Back");
        backBtn.setOnClickListener(v -> closeExoPlayer(true));
        topActions.addView(backBtn);

        if (quality != null && !quality.isEmpty()) {
            TextView qBadge = new TextView(this);
            qBadge.setText("  " + quality + "  ");
            qBadge.setTextColor(Color.parseColor("#46d369"));
            qBadge.setBackgroundColor(Color.parseColor("#CC14141b"));
            qBadge.setPadding(dp(8), dp(6), dp(8), dp(6));
            topActions.addView(qBadge);
        }

        Button vlcBtn = new Button(this);
        vlcBtn.setText("Open in VLC");
        vlcBtn.setOnClickListener(v -> launchExternalVideo(streamUrl, title));
        topActions.addView(vlcBtn);

        nativePlayerWrap.addView(topActions, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START));
        root.addView(nativePlayerWrap, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(30000)
                .setAllowCrossProtocolRedirects(true);
        exoPlayer = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(httpFactory))
                .build();
        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onPlayerError(PlaybackException error) {
                Toast.makeText(MainActivity.this, "Format issue — tap 'Open in VLC' above.", Toast.LENGTH_LONG).show();
            }
        });
        playerView.setPlayer(exoPlayer);

        MediaItem.Builder mb = new MediaItem.Builder().setUri(Uri.parse(streamUrl));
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
                    JSONObject data = startNativeTorrent(source);
                    res = new JSONObject().put("ok", true).put("data", data).toString();
                } catch (Exception e) {
                    res = errJson(e.getMessage());
                }
                sendCb(cbId, res);
            });
        }

        @JavascriptInterface
        public String stop() {
            streamSessionId++;
            bg.execute(MainActivity.this::stopNativeTorrent);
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

    // ---------- Native Torrent Engine (libtorrent4j) ----------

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
        deleteDir(cacheDir);
    }

    private JSONObject startNativeTorrent(String source) throws Exception {
        int sid = ++streamSessionId;
        stopNativeTorrent();
        if (!cacheDir.exists()) cacheDir.mkdirs();
        ensureLtSession();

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
        if (bestIdx < 0) throw new Exception("No playable video file found in this torrent.");

        prios[bestIdx] = Priority.TOP_PRIORITY;
        for (int sIdx : subIndices) prios[sIdx] = Priority.TOP_PRIORITY;

        ltSession.download(ti, cacheDir, null, prios, null, TorrentFlags.SEQUENTIAL_DOWNLOAD);
        TorrentHandle th = ltSession.find(ti.infoHash());
        activeHandle = th;

        int pieceLen = ti.pieceLength();
        int firstPiece = ti.files().pieceIndexAtFile(bestIdx);
        int lastPiece = (int) Math.min(ti.numPieces() - 1, firstPiece + Math.max(0, (bestSize - 1) / Math.max(1, pieceLen)));

        activePieceLength = pieceLen;
        activeFirstPiece = firstPiece;
        activeLastPiece = lastPiece;
        activeVideoSize = bestSize;
        activeVideoFile = new File(cacheDir, ti.files().filePath(bestIdx));

        if (th != null) {
            th.resume();
            for (int p = firstPiece; p <= Math.min(lastPiece, firstPiece + 3); p++) {
                th.piecePriority(p, Priority.TOP_PRIORITY);
                th.setPieceDeadline(p, 0);
            }
            for (int p = Math.max(firstPiece, lastPiece - 1); p <= lastPiece; p++) {
                th.piecePriority(p, Priority.TOP_PRIORITY);
                th.setPieceDeadline(p, 0);
            }
        }

        activeSubFiles.clear();
        JSONArray subArr = new JSONArray();
        for (int i = 0; i < subIndices.size(); i++) {
            int sIdx = subIndices.get(i);
            File sf = new File(cacheDir, ti.files().filePath(sIdx));
            activeSubFiles.add(sf);
            subArr.put(new JSONObject()
                    .put("id", "tor_" + i)
                    .put("lang", "EXT")
                    .put("label", ti.files().fileName(sIdx))
                    .put("url", "http://127.0.0.1:" + httpPort + "/sub/" + i));
        }

        emitJsStatus("Buffering video header...");
        long deadline = System.currentTimeMillis() + 50000;
        while (sid == streamSessionId && System.currentTimeMillis() < deadline) {
            emitJsStats(th);
            boolean ready = activeVideoFile.exists() && (th == null || (th.havePiece(firstPiece) && (firstPiece == lastPiece || th.havePiece(firstPiece + 1))));
            if (ready) break;
            Thread.sleep(500);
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
        Map<String, JSONObject> dedup = new LinkedHashMap<>();
        List<JSONObject> extra = new ArrayList<>();
        boolean all = "all".equals(provider) || provider.isEmpty();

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
                String cleaned = query.replaceAll("(?i)\\s+S\\d+E\\d+.*", "").trim();
                boolean isSeries = query.matches("(?i).*\\bS\\d+E\\d+.*");
                String imdb = resolveImdbId(cleaned, isSeries ? "series" : "movie");
                if (imdb != null) {
                    String type = isSeries ? "series" : "movie";
                    String raw = httpGet("https://torrentio.strem.fun/sort=seeders/stream/" + type + "/" + URLEncoder.encode(imdb, "UTF-8") + ".json");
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

    private byte[] httpGetBytes(String urlStr) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(12000);
        c.setRequestProperty("User-Agent", "StreamLite/1.2");
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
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
        c.setConnectTimeout(10000);
        c.setReadTimeout(12000);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("User-Agent", "StreamLite/1.2");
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
    protected void onPause() {
        super.onPause();
        if (exoPlayer != null) exoPlayer.pause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        running = false;
        closeExoPlayer(false);
        stopNativeTorrent();
        if (ltSession != null) try { ltSession.stop(); } catch (Exception ignored) { }
        if (httpServer != null) try { httpServer.close(); } catch (Exception ignored) { }
        destroyWeb();
        bg.shutdownNow();
        super.onDestroy();
    }
}
