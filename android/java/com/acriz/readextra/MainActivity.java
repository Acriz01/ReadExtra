package com.acriz.readextra;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Log;
import android.view.ActionMode;
import android.view.DisplayCutout;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.widget.FrameLayout;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** A window around the shared interface, plus what only Android can do. */
public final class MainActivity extends Activity {
    static final String ORIGIN = "https://app.readextra.local";
    private static final int PICK_FILE = 1, PICK_BOOK = 2, MARK = 0x5258, TRANSLATE = 0x5259;
    private static WeakReference<MainActivity> current = new WeakReference<>(null);
    private static final Handler main = new Handler(Looper.getMainLooper());

    private WebView web;
    private Bridge bridge;
    AppUpdate updates;
    static void updateResult(Intent intent) {
        MainActivity live = current.get();
        if (live != null && live.updates != null) live.updates.result(intent);
    }
    private boolean ready, immersive, darkBars;
    private JSONObject waiting;
    private int pluginCall;

    /** Tells the page something; quietly does nothing when there is no page. */
    static void emit(final String name, final JSONObject payload) {
        main.post(new Runnable() {
            @Override public void run() {
                MainActivity activity = current.get();
                if (activity == null || activity.web == null) return;
                // U+2028/9 are line ends in older JavaScript but not in JSON
                String json = payload.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
                activity.web.evaluateJavascript("window.rxEvent&&rxEvent(" + JSONObject.quote(name) + "," + json + ")", null);
            }
        });
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        rememberCrashes(getApplicationContext());
        current = new WeakReference<>(this);
        if (Build.VERSION.SDK_INT >= 28) getWindow().getAttributes().layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        darkBars = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;

        try { web = new ReaderView(this); }
        catch (RuntimeException e) { webViewProblem(); return; }
        if (tooOld()) { webViewProblem(); return; }
        bridge = new Bridge(this);
        updates = new AppUpdate(this, bridge);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        // keep answering while reading aloud in the background
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.addJavascriptInterface(bridge, "RxAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d("ReadExtra", m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return true;
            }
        });
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) { sendInsets(insets); return insets; }
        });
        setContentView(root);
        applyBars();
        web.loadUrl(ORIGIN + "/");
        openFrom(getIntent());
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if (!"https".equals(scheme) && !"http".equals(scheme)) return null;
            // everything else on the internet is out of reach for the page and for books
            if (!uri.toString().startsWith(ORIGIN + "/")) return Bridge.plain(403, "Forbidden");
            return bridge.answer(uri);
        }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !Files.mayShow(request.getUrl().toString(), request.isForMainFrame(), ORIGIN);
        }
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // out of memory: start the page again, the place in the book is saved
            ((ViewGroup) view.getParent()).removeView(view);
            view.destroy();
            web = null;
            recreate();
            return true;
        }
    }

    /** Adds "highlight" and "translate" to the menu Android shows for selected text. */
    private static final class ReaderView extends WebView {
        ReaderView(Context context) { super(context); }
        @Override public ActionMode startActionMode(ActionMode.Callback callback, int type) {
            return super.startActionMode(type == ActionMode.TYPE_FLOATING ? new WithMark(callback) : callback, type);
        }
    }
    private static final class WithMark extends ActionMode.Callback2 {
        private final ActionMode.Callback inner;
        WithMark(ActionMode.Callback inner) { this.inner = inner; }
        private void add(Menu menu) {
            if (Bridge.markLabel != null && menu.findItem(MARK) == null)
                menu.add(Menu.NONE, MARK, 1, Bridge.markLabel).setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS);
            if (Bridge.translateLabel != null && menu.findItem(TRANSLATE) == null)
                menu.add(Menu.NONE, TRANSLATE, 2, Bridge.translateLabel).setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS);
        }
        @Override public boolean onCreateActionMode(ActionMode mode, Menu menu) {
            boolean shown = inner.onCreateActionMode(mode, menu);
            if (shown) add(menu);
            return shown;
        }
        @Override public boolean onPrepareActionMode(ActionMode mode, Menu menu) {
            boolean changed = inner.onPrepareActionMode(mode, menu);
            add(menu);
            return changed;
        }
        @Override public boolean onActionItemClicked(final ActionMode mode, MenuItem item) {
            int id = item.getItemId();
            if (id != MARK && id != TRANSLATE) return inner.onActionItemClicked(mode, item);
            emit(id == MARK ? "highlight" : "translate", new JSONObject());
            main.postDelayed(new Runnable() { @Override public void run() { mode.finish(); } }, 200);
            return true;
        }
        @Override public void onDestroyActionMode(ActionMode mode) { inner.onDestroyActionMode(mode); }
        @Override public void onGetContentRect(ActionMode mode, View view, Rect out) {
            if (inner instanceof ActionMode.Callback2) ((ActionMode.Callback2) inner).onGetContentRect(mode, view, out);
            else super.onGetContentRect(mode, view, out);
        }
    }

    // ---- window
    @SuppressWarnings("deprecation")
    private void applyBars() {
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if (immersive) flags |= View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
        if (!darkBars) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }
    void hideBars(boolean value) { immersive = value; applyBars(); }
    void setBars(boolean dark) { darkBars = dark; applyBars(); }
    void keepScreenOn(boolean value) {
        if (value) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    void setOrientation(String mode) {
        int value = ActivityInfo.SCREEN_ORIENTATION_FULL_USER;
        if (mode.equals("sensor")) value = ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR;
        if (mode.equals("portrait")) value = ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT;
        if (mode.equals("landscape")) value = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        setRequestedOrientation(value);
    }

    private WindowInsets lastInsets;
    @SuppressWarnings("deprecation")
    private void sendInsets(WindowInsets insets) {
        lastInsets = insets;
        float density = getResources().getDisplayMetrics().density;
        DisplayCutout cutout = Build.VERSION.SDK_INT >= 28 ? insets.getDisplayCutout() : null;
        try {
            emit("insets", new JSONObject()
                    .put("top", insets.getSystemWindowInsetTop() / density).put("bottom", insets.getSystemWindowInsetBottom() / density)
                    .put("left", insets.getSystemWindowInsetLeft() / density).put("right", insets.getSystemWindowInsetRight() / density)
                    .put("cutTop", cutout == null ? 0 : cutout.getSafeInsetTop() / density)
                    .put("cutLeft", cutout == null ? 0 : cutout.getSafeInsetLeft() / density)
                    .put("cutRight", cutout == null ? 0 : cutout.getSafeInsetRight() / density));
        } catch (JSONException ignored) { }
    }

    /** The page has started and listens now. */
    void pageReady() {
        ready = true;
        if (lastInsets != null) sendInsets(lastInsets);
        if (waiting != null) { emit("open-file", waiting); waiting = null; }
    }

    // ---- access to the books
    boolean hasAccess() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE") == PackageManager.PERMISSION_GRANTED;
    }
    void requestAccess() {
        if (Build.VERSION.SDK_INT < 30) {
            requestPermissions(new String[] { "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE" }, 1);
            return;
        }
        try { startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName()))); }
        catch (ActivityNotFoundException e) { startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); }
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) { emit("resume", new JSONObject()); }

    @Override protected void onPause() {
        if (updates != null) updates.resumed(false);
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (updates != null) updates.resumed(true);
        applyBars();
        emit("resume", new JSONObject());
    }
    @Override public void onWindowFocusChanged(boolean focused) { super.onWindowFocusChanged(focused); if (focused) applyBars(); }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("!!(window.rxBack&&rxBack())", new ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) { if (!"true".equals(handled)) moveTaskToBack(true); }
        });
    }
    @Override protected void onDestroy() {
        if (updates != null) updates.cancel();
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    // ---- "open with ReadExtra"
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); openFrom(intent); }
    private void openFrom(final Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return;
        final Uri uri = intent.getData();
        setIntent(new Intent());
        bridge.background(new Runnable() {
            @Override public void run() {
                try {
                    final File file = localCopy(uri, intent.getType());
                    final JSONObject payload = new JSONObject().put("p", file.getPath()).put("s", file.length()).put("m", file.lastModified());
                    main.post(new Runnable() {
                        @Override public void run() { if (ready) emit("open-file", payload); else waiting = payload; }
                    });
                } catch (Exception e) { Log.w("ReadExtra", "open", e); }
            }
        });
    }
    private File localCopy(Uri uri, String type) throws Exception {
        // many file managers hand over a path that can be read directly
        String path = uri.getPath() == null ? "" : uri.getPath();
        int at = path.indexOf("/storage/");
        if (at >= 0) {
            File direct = new File(path.substring(at));
            if (direct.isFile() && direct.canRead()) return direct;
        }
        String name = null;
        if ("content".equals(uri.getScheme())) try (Cursor cursor = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        }
        if (name == null) name = uri.getLastPathSegment() == null ? "book" : new File(uri.getLastPathSegment()).getName();
        if (!Files.isBook(name)) name += ending(type != null ? type : getContentResolver().getType(uri));
        File folder = new File(getCacheDir(), "open");
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) file.delete();
        folder.mkdirs();
        File copy = new File(folder, name.replaceAll("[/\\x00-\\x1f]", "_"));
        try (InputStream in = getContentResolver().openInputStream(uri); FileOutputStream out = new FileOutputStream(copy)) { Files.copy(in, out); }
        return copy;
    }

    private static String ending(String type) {
        if (type == null) return "";
        if (type.equals("application/pdf")) return ".pdf";
        if (type.equals("text/plain")) return ".txt";
        if (type.equals("application/epub+zip")) return ".epub";
        if (type.contains("wordprocessingml") || type.endsWith("office.docx")) return ".docx";
        if (type.contains("msword") || type.endsWith("office.doc")) return ".doc";
        return type.contains("mobi") || type.contains("amazon") ? ".mobi" : "";
    }

    // ---- choosing one book, which is opened without joining the library
    void pickBook(int call) {
        pluginCall = call;
        try {
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK_BOOK);
        } catch (ActivityNotFoundException e) { Bridge.fail(call, e); }
    }

    // ---- choosing a plugin file or a picture
    void pickFile(int call, boolean image) {
        pluginCall = call;
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*");
            if (!image) intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/zip", "application/json", "application/octet-stream" });
            startActivityForResult(intent, PICK_FILE);
        } catch (ActivityNotFoundException e) { Bridge.fail(call, e); }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        if (request == AppUpdate.ALLOW_INSTALL) { updates.permissionResult(); return; }
        if (request != PICK_FILE && request != PICK_BOOK) return;
        final boolean book = request == PICK_BOOK;
        final int call = pluginCall;
        if (result != RESULT_OK || data == null || data.getData() == null) { Bridge.reply(call, new JSONObject()); return; }
        final Uri uri = data.getData();
        bridge.background(new Runnable() {
            @Override public void run() {
                if (book) {
                    try {
                        File file = localCopy(uri, null);
                        Bridge.reply(call, new JSONObject().put("p", file.getPath()).put("s", file.length()).put("m", file.lastModified()));
                    } catch (Exception e) { Bridge.fail(call, e); }
                    return;
                }
                try (InputStream in = getContentResolver().openInputStream(uri); Cursor cursor = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                    String name = cursor != null && cursor.moveToFirst() ? cursor.getString(0) : "plugin.zip";
                    Bridge.reply(call, new JSONObject().put("name", name).put("blob", bridge.keep(Files.bytes(in))));
                } catch (Exception e) { Bridge.fail(call, e); }
            }
        });
    }

    // ---- when something is wrong
    private boolean tooOld() {
        PackageInfo info = WebView.getCurrentWebViewPackage();
        if (info == null || info.versionName == null) return false;
        try { return Integer.parseInt(info.versionName.split("\\.")[0]) < 112; } catch (NumberFormatException e) { return false; }
    }
    private void webViewProblem() {
        boolean zh = getResources().getConfiguration().getLocales().get(0).getLanguage().equals("zh");
        web = null;
        new AlertDialog.Builder(this).setTitle("ReadExtra").setCancelable(false)
                .setMessage(zh ? "ReadExtra 需要較新的「Android System WebView」。請到應用程式商店更新後再開啟。"
                        : "ReadExtra needs a newer Android System WebView. Please update it in your app store and try again.")
                .setPositiveButton(zh ? "更新" : "Update", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int which) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview"))); }
                        catch (ActivityNotFoundException ignored) { }
                        finish();
                    }
                }).show();
    }
    /** Keeps the last crash, so that the next start can show it. */
    private static void rememberCrashes(final Context context) {
        final Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
        if (before instanceof CrashNote) return;
        Thread.setDefaultUncaughtExceptionHandler(new CrashNote(context, before));
    }
    private static final class CrashNote implements Thread.UncaughtExceptionHandler {
        private final Context context;
        private final Thread.UncaughtExceptionHandler before;
        CrashNote(Context context, Thread.UncaughtExceptionHandler before) { this.context = context; this.before = before; }
        @Override public void uncaughtException(Thread thread, Throwable error) {
            try {
                StringWriter text = new StringWriter();
                text.append("Android ").append(Build.VERSION.RELEASE).append(", ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL).append('\n');
                error.printStackTrace(new PrintWriter(text));
                File dir = new File(context.getFilesDir(), "library");
                dir.mkdirs();
                Files.write(new File(dir, "crash.json"), JSONObject.quote(text.toString()).getBytes(StandardCharsets.UTF_8));
            } catch (Throwable ignored) { }
            if (before != null) before.uncaughtException(thread, error);
        }
    }
}
