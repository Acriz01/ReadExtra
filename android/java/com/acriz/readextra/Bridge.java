package com.acriz.readextra;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What the page can ask for. Reading goes through ordinary GET requests
 * (answer), everything else through the methods marked JavascriptInterface.
 * Scripts inside books never run, so only our own page can reach this.
 */
public final class Bridge {
    static volatile String markLabel, translateLabel;
    private static final String CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; "
            + "style-src 'self' 'unsafe-inline' blob: data:; img-src 'self' blob: data:; font-src 'self' blob: data:; "
            + "media-src 'self' blob: data:; connect-src 'self' blob: data:; frame-src 'self' blob: data:; object-src 'none'; form-action 'none'; base-uri 'none'";
    private final MainActivity activity;
    private final File data, covers, big;
    private final ExecutorService workers = Executors.newCachedThreadPool();
    private final Map<String, byte[]> blobs = new ConcurrentHashMap<>();
    private final AtomicInteger serial = new AtomicInteger();

    Bridge(MainActivity activity) {
        this.activity = activity;
        data = new File(activity.getFilesDir(), "library");
        covers = new File(data, "covers");
        covers.mkdirs();
        // translation packs are too big for Android's own backup, and the sign-in must not travel
        big = new File(activity.getNoBackupFilesDir(), "library");
        big.mkdirs();
    }
    private File place(String name) throws IOException { return Files.own(name.startsWith("mt-") || name.equals("cloud.json") ? big : data, name); }
    void background(Runnable job) { workers.execute(job); }
    String keep(byte[] bytes) { String id = "b" + serial.incrementAndGet(); blobs.put(id, bytes); return id; }

    // ---- GET requests
    WebResourceResponse answer(Uri uri) {
        String path = uri.getPath() == null ? "/" : uri.getPath();
        try {
            switch (path) {
                case "/~scan": return json(scan(new JSONArray(uri.getQueryParameter("roots"))));
                case "/~load": {
                    File file = place(uri.getQueryParameter("n"));
                    return json(file.isFile() ? JSONObject.quote(Files.read(file)) : "null");
                }
                case "/~stat": {
                    File file = new File(uri.getQueryParameter("p"));
                    return json(entry(new Files.Found(file)).toString());
                }
                case "/~folders": return json(folders(uri.getQueryParameter("p")));
                case "/~file": {
                    String name = uri.getQueryParameter("p");
                    File file = new File(name);
                    if (!Files.isBook(name) || !file.isFile()) return plain(404, "Not Found");
                    String a = uri.getQueryParameter("a"), b = uri.getQueryParameter("b");
                    long start = a == null ? 0 : Long.parseLong(a), end = b == null ? file.length() : Long.parseLong(b);
                    return respond("application/octet-stream", "no-store", Files.slice(file, start, end));
                }
                case "/~data": {
                    String name = uri.getQueryParameter("n");
                    if (!name.startsWith("mt-")) return plain(404, "Not Found");
                    return respond("application/octet-stream", "no-store", new FileInputStream(place(name)));
                }
                case "/~cover": return respond("image/jpeg", "max-age=31536000", new FileInputStream(Files.own(covers, uri.getQueryParameter("id") + ".jpg")));
                case "/~blob": {
                    byte[] bytes = blobs.remove(uri.getQueryParameter("id"));
                    return bytes == null ? plain(404, "Not Found") : respond("application/octet-stream", "no-store", new ByteArrayInputStream(bytes));
                }
            }
            String asset = path.equals("/") ? "/index.html" : path;
            if (asset.contains("..")) return plain(404, "Not Found");
            WebResourceResponse response = respond(mime(asset), "no-cache", activity.getAssets().open("app" + asset));
            response.getResponseHeaders().put("Content-Security-Policy", CSP);
            return response;
        } catch (Exception e) {
            if (!(e instanceof java.io.FileNotFoundException)) Log.w("ReadExtra", path, e);
            return plain(404, "Not Found");
        }
    }
    private static String mime(String path) {
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "html": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "png": return "image/png";
            case "webp": return "image/webp";
            case "svg": return "image/svg+xml";
            case "wasm": return "application/wasm";
            default: return "application/octet-stream";
        }
    }
    private static WebResourceResponse respond(String mime, String cache, InputStream body) {
        boolean text = mime.startsWith("text/") || mime.endsWith("json");
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", cache);
        return new WebResourceResponse(mime, text ? "utf-8" : null, 200, "OK", headers, body);
    }
    private static WebResourceResponse json(String text) {
        return respond("application/json", "no-store", new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
    }
    static WebResourceResponse plain(int status, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", status, reason, new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
    }

    private static JSONObject entry(Files.Found file) throws JSONException {
        return new JSONObject().put("p", file.path).put("s", file.size).put("m", file.modified);
    }
    private String scan(JSONArray folders) throws JSONException {
        JSONArray roots = new JSONArray();
        Map<String, Files.Found> files = new LinkedHashMap<>();
        boolean access = activity.hasAccess();
        String phone = Environment.getExternalStorageDirectory().getPath();
        for (int i = 0; i < folders.length(); i++) {
            String path = folders.getString(i);
            List<Files.Found> found = new ArrayList<>();
            List<String> unreadable = new ArrayList<>();
            boolean ok = access && Files.scan(new File(path), path.equals(phone), found, unreadable);
            for (Files.Found file : found) files.put(file.path, file);
            roots.put(new JSONObject().put("path", path).put("ok", ok).put("unreadable", new JSONArray(unreadable)));
        }
        JSONArray list = new JSONArray();
        for (Files.Found file : files.values()) list.put(entry(file));
        return new JSONObject().put("roots", roots).put("files", list).toString();
    }

    /** For the folder chooser. Without a path: the phone itself and any memory cards. */
    private String folders(String path) throws JSONException {
        JSONArray list = new JSONArray();
        List<File> storages = new ArrayList<>();
        for (File own : activity.getExternalFilesDirs(null)) {
            if (own == null) continue;
            int cut = own.getPath().indexOf("/Android/");
            if (cut > 0) storages.add(new File(own.getPath().substring(0, cut)));
        }
        if (path == null || path.isEmpty()) {
            for (int i = 0; i < storages.size(); i++)
                list.put(new JSONObject().put("path", storages.get(i).getPath()).put("kind", i == 0 ? "phone" : "card"));
            return new JSONObject().put("path", JSONObject.NULL).put("folders", list).put("books", 0).toString();
        }
        File dir = new File(path);
        int storage = storages.indexOf(dir);
        for (File child : Files.folders(dir)) list.put(new JSONObject().put("path", child.getPath()).put("name", child.getName()));
        return new JSONObject().put("path", path).put("kind", storage < 0 ? "" : storage == 0 ? "phone" : "card")
                .put("parent", storage >= 0 ? "" : dir.getParent()).put("folders", list).put("books", Files.booksIn(dir)).toString();
    }

    // ---- calls that answer at once
    @JavascriptInterface public boolean save(String name, String text) {
        try { Files.write(place(name), text.getBytes(StandardCharsets.UTF_8)); return true; }
        catch (IOException e) { Log.e("ReadExtra", "save", e); return false; }
    }
    @JavascriptInterface public void remove(String name) { try { place(name).delete(); } catch (IOException ignored) { } }
    @JavascriptInterface public void saveCover(String id, String base64) {
        try { Files.write(Files.own(covers, id + ".jpg"), Base64.decode(base64, Base64.DEFAULT)); }
        catch (IOException e) { Log.w("ReadExtra", "cover", e); }
    }
    @JavascriptInterface public void deleteCovers(String ids) {
        try {
            JSONArray list = new JSONArray(ids);
            for (int i = 0; i < list.length(); i++) Files.own(covers, list.getString(i) + ".jpg").delete();
        } catch (JSONException | IOException ignored) { }
    }
    /** Big files come over in pieces; the first one starts the file anew. */
    @JavascriptInterface public boolean writeData(String name, String base64, boolean first) {
        if (!name.startsWith("mt-")) return false;
        try (FileOutputStream out = new FileOutputStream(place(name), !first)) { out.write(Base64.decode(base64, Base64.DEFAULT)); return true; }
        catch (IOException e) { Log.w("ReadExtra", "data", e); return false; }
    }
    @JavascriptInterface public boolean hasAccess() { return activity.hasAccess(); }
    @JavascriptInterface public void requestAccess() { ui(new Runnable() { @Override public void run() { activity.requestAccess(); } }); }
    @JavascriptInterface public void setImmersive(final boolean value) { ui(new Runnable() { @Override public void run() { activity.hideBars(value); } }); }
    @JavascriptInterface public void setBars(final boolean dark) { ui(new Runnable() { @Override public void run() { activity.setBars(dark); } }); }
    @JavascriptInterface public void keepAwake(final boolean value) { ui(new Runnable() { @Override public void run() { activity.keepScreenOn(value); } }); }
    @JavascriptInterface public void setOrientation(final String mode) { ui(new Runnable() { @Override public void run() { activity.setOrientation(mode); } }); }
    @JavascriptInterface public void setMarkLabel(String label) { markLabel = label == null || label.isEmpty() ? null : label; }
    @JavascriptInterface public void setTranslateLabel(String label) { translateLabel = label == null || label.isEmpty() ? null : label; }
    @JavascriptInterface public void ready() { ui(new Runnable() { @Override public void run() { activity.pageReady(); } }); }
    @JavascriptInterface public void openExternal(final String url) {
        if (!url.matches("(?i)https?://.*")) return;
        ui(new Runnable() {
            @Override public void run() {
                try { activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (ActivityNotFoundException ignored) { }
            }
        });
    }
    private void ui(Runnable job) { activity.runOnUiThread(job); }

    @JavascriptInterface public void speech(final String command, final String json) {
        ui(new Runnable() {
            @Override public void run() {
                try { SpeechService.command(activity, command, new JSONObject(json)); }
                catch (JSONException e) { Log.w("ReadExtra", command, e); }
            }
        });
    }

    // ---- calls that answer later
    static void reply(int id, JSONObject payload) {
        try { MainActivity.emit("reply", payload.put("id", id)); } catch (JSONException ignored) { }
    }
    static void fail(int id, Exception error) {
        try { reply(id, new JSONObject().put("error", error.getMessage() == null ? error.toString() : error.getMessage())); } catch (JSONException ignored) { }
    }
    @JavascriptInterface public void call(final int id, final String method, final String json) {
        if (method.startsWith("update-")) {
            ui(new Runnable() { @Override public void run() {
                if (method.equals("update-permission")) activity.updates.permission(id);
                else if (method.equals("update-install")) activity.updates.install(id, json);
                else if (method.equals("update-cancel")) { activity.updates.cancel(); reply(id, new JSONObject()); }
                else fail(id, new IOException("unknown call"));
            } });
            return;
        }
        if (method.equals("pick-book")) {
            ui(new Runnable() { @Override public void run() { activity.pickBook(id); } });
            return;
        }
        if (method.equals("pick-plugin") || method.equals("pick-image")) {
            final boolean image = method.equals("pick-image");
            ui(new Runnable() { @Override public void run() { activity.pickFile(id, image); } });
            return;
        }
        if (method.equals("cancel-sign-in")) {
            Loopback open = signIn;
            if (open != null) open.close();
            reply(id, new JSONObject());
            return;
        }
        background(new Runnable() {
            @Override public void run() {
                try {
                    JSONObject p = new JSONObject(json);
                    if (method.equals("request")) request(id, p);
                    else if (method.equals("download")) download(id, p);
                    else if (method.equals("fetch-to")) fetchTo(id, p);
                    else if (method.equals("sign-in")) signIn(id, p);
                    else if (method.equals("delete-files")) deleteFiles(id, p);
                    else if (method.equals("save-log")) saveLog(id, p);
                    else throw new IOException("unknown call");
                } catch (Exception e) { fail(id, e); }
            }
        });
    }
    /** The problem log as a text file in the downloads folder, where people find it. */
    private void saveLog(int id, JSONObject p) throws Exception {
        File folder = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        folder.mkdirs();
        String time = new java.text.SimpleDateFormat("yyyy-MM-dd-HH-mm-ss", Locale.ROOT).format(new java.util.Date());
        File file = new File(folder, "ReadExtra-log-" + time + ".txt");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(("Android " + android.os.Build.VERSION.RELEASE + ", " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + "\n" + p.getString("text")).getBytes(StandardCharsets.UTF_8));
        }
        android.media.MediaScannerConnection.scanFile(activity, new String[] { file.getPath() }, null, null);
        reply(id, new JSONObject().put("path", file.getPath()));
    }
    private static Map<String, String> headers(JSONObject p) throws JSONException {
        Map<String, String> out = new LinkedHashMap<>();
        JSONObject headers = p.optJSONObject("headers");
        if (headers != null) for (Iterator<String> names = headers.keys(); names.hasNext(); ) { String name = names.next(); out.put(name, headers.getString(name)); }
        return out;
    }
    private void request(int id, JSONObject p) throws Exception {
        byte[] body = p.isNull("body") ? null : Base64.decode(p.getString("body"), Base64.DEFAULT);
        try (Http.Response response = Http.send(p.optString("method", "GET").toUpperCase(Locale.ROOT), p.getString("url"), headers(p), body)) {
            reply(id, new JSONObject().put("status", response.status).put("headers", new JSONObject(response.headers)).put("blob", keep(Files.bytes(response.body))));
        }
    }
    /** Only when the switch in the settings is on, and only books inside the folders of the library. */
    private void deleteFiles(int id, JSONObject p) throws Exception {
        if (!new JSONObject(Files.read(place("settings.json"))).optBoolean("deleteFiles")) throw new IOException("deleting files is turned off");
        JSONArray list = new JSONObject(Files.read(place("library.json"))).getJSONArray("folders");
        List<String> folders = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) folders.add(list.getString(i));
        JSONArray paths = p.getJSONArray("paths"), deleted = new JSONArray(), failed = new JSONArray();
        for (int i = 0; i < paths.length(); i++) {
            String path = paths.getString(i);
            if (Files.mayDelete(new File(path), folders) && new File(path).delete()) deleted.put(path);
            else failed.put(new JSONObject().put("p", path).put("reason", "refused"));
        }
        // other apps and a connected computer should not go on listing them
        String[] gone = new String[deleted.length()];
        for (int i = 0; i < gone.length; i++) gone[i] = deleted.getString(i);
        if (gone.length > 0) android.media.MediaScannerConnection.scanFile(activity, gone, null, null);
        reply(id, new JSONObject().put("deleted", deleted).put("failed", failed));
    }
    private volatile Loopback signIn;
    private void signIn(int id, JSONObject p) throws Exception {
        try (Loopback loopback = new Loopback()) {
            signIn = loopback;
            Loopback.Answer answer = loopback.await(p.getString("url"), p.getString("state"), p.getString("done"), new Loopback.Opener() {
                @Override public void open(String url) { openExternal(url); }
            });
            reply(id, new JSONObject().put("redirect", answer.redirect).put("code", answer.code == null ? JSONObject.NULL : answer.code).put("error_text", answer.error == null ? JSONObject.NULL : answer.error));
        } finally { signIn = null; }
    }
    private void fetchTo(int id, JSONObject p) throws Exception {
        String name = p.getString("name");
        if (!name.startsWith("mt-")) throw new IOException("bad name");
        File file = place(name), part = new File(file.getPath() + ".part");
        long done = 0, last = 0;
        try (Http.Response response = Http.send("GET", p.getString("url"), new LinkedHashMap<String, String>(), null)) {
            if (response.status != 200) throw new IOException("HTTP " + response.status);
            String length = response.headers.get("content-length");
            long total = length == null ? 0 : Long.parseLong(length);
            byte[] buffer = new byte[65536];
            try (FileOutputStream out = new FileOutputStream(part)) {
                for (int n; (n = response.body.read(buffer)) > 0; ) {
                    out.write(buffer, 0, n);
                    done += n;
                    if (System.currentTimeMillis() - last < 150) continue;
                    last = System.currentTimeMillis();
                    MainActivity.emit("fetch-progress", new JSONObject().put("id", p.getInt("id")).put("done", done).put("total", total));
                }
            }
            if (!part.renameTo(file)) throw new IOException("cannot write " + name);
        } finally { part.delete(); }
        reply(id, new JSONObject().put("size", done));
    }
    private void download(int id, JSONObject p) throws Exception {
        File file = Files.place(new File(p.getString("folder")), p.getString("filename")), part = new File(file.getPath() + ".part");
        try (Http.Response response = Http.send("GET", p.getString("url"), headers(p), null)) {
            if (response.status != 200) throw new IOException("HTTP " + response.status);
            try (FileOutputStream out = new FileOutputStream(part)) { Files.copy(response.body, out); }
            if (!part.renameTo(file)) throw new IOException("cannot write " + file.getName());
        } finally { part.delete(); }
        reply(id, new JSONObject().put("path", file.getPath()));
    }
}
