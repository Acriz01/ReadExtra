package com.acriz.readextra;

import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** One foreground, user-requested update. No service, scheduled check or public APK file. */
final class AppUpdate {
    static final int ALLOW_INSTALL = 0x525a;
    private final MainActivity activity;
    private final Bridge bridge;
    private int permissionCall;
    private volatile Job job;
    private boolean resumed;
    private Intent pendingConfirmation;

    AppUpdate(MainActivity activity, Bridge bridge) {
        this.activity = activity;
        this.bridge = bridge;
    }

    void permission(int call) {
        try {
            if (permissionCall != 0 || job != null) throw new IOException("busy");
            if (activity.getPackageManager().canRequestPackageInstalls()) {
                Bridge.reply(call, new JSONObject());
                return;
            }
            permissionCall = call;
            activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())), ALLOW_INSTALL);
        } catch (Exception e) {
            if (permissionCall == call) permissionCall = 0;
            Bridge.fail(call, new IOException("permission"));
        }
    }

    void permissionResult() {
        int call = permissionCall;
        permissionCall = 0;
        if (call == 0) return;
        if (activity.getPackageManager().canRequestPackageInstalls()) Bridge.reply(call, new JSONObject());
        else Bridge.fail(call, new IOException("permission"));
    }

    void install(int call, String json) {
        if (job != null) { Bridge.fail(call, new IOException("busy")); return; }
        job = new Job(call, json);
        bridge.background(job);
    }

    void cancel() {
        Job active = job;
        if (active != null && !active.committed) {
            active.cancelled = true;
            final HttpsURLConnection c = active.connection;
            if (c != null) bridge.background(new Runnable() { public void run() { c.disconnect(); } });
        }
    }

    void resumed(boolean value) {
        resumed = value;
        if (resumed && pendingConfirmation != null && job != null) {
            Intent confirmation = pendingConfirmation;
            pendingConfirmation = null;
            try { activity.startActivity(confirmation); }
            catch (RuntimeException e) { finish(job, "install"); }
        }
    }

    void result(Intent data) {
        Job active = job;
        if (active == null || active.sessionId < 0 || data.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != active.sessionId) return;
        int status = data.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            pendingConfirmation = data.getParcelableExtra(Intent.EXTRA_INTENT);
            if (pendingConfirmation == null) finish(active, "install");
            else resumed(resumed);
        } else finish(active, status == PackageInstaller.STATUS_SUCCESS ? null :
            status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" :
            status == PackageInstaller.STATUS_FAILURE_STORAGE ? "storage" : "install");
    }

    private void finish(Job active, String error) {
        if (job != active) return;
        job = null;
        pendingConfirmation = null;
        if (error == null) Bridge.reply(active.call, new JSONObject());
        else Bridge.fail(active.call, new IOException(error));
    }

    /** GitHub returns a short-lived redirect to its release asset storage. */
    private static boolean allowed(URL url) {
        String host = url.getHost();
        return "https".equals(url.getProtocol()) && url.getUserInfo() == null &&
                (url.getPort() == -1 || url.getPort() == 443) &&
                (host.equals("github.com") || host.equals("release-assets.githubusercontent.com") ||
                 host.equals("objects.githubusercontent.com") || host.equals("github-releases.githubusercontent.com"));
    }

    private final class Job implements Runnable {
        final int call;
        final String json;
        volatile HttpsURLConnection connection;
        volatile boolean cancelled, committed;
        volatile int sessionId = -1;

        Job(int call, String json) { this.call = call; this.json = json; }
        void check() throws IOException { if (cancelled) throw new IOException("cancelled"); }

        public void run() {
            File file = null;
            String phase = "verify";
            try {
                JSONObject offer = new JSONObject(json);
                String version = offer.getString("version"), digest = offer.getString("sha256");
                long size = offer.getLong("size");
                if (!version.matches("[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}") || !digest.matches("[a-f0-9]{64}") ||
                        size < 1 || size > 1073741824L) throw new IOException();
                String source = "https://github.com/Acriz01/ReadExtra/releases/download/v" + version +
                        "/ReadExtra-" + version + "-android.apk";
                if (!activity.getPackageManager().canRequestPackageInstalls()) throw new IOException("permission");
                phase = "storage";
                File cache = activity.getCacheDir();
                if (cache.getUsableSpace() < size * 2) throw new IOException();
                file = File.createTempFile("readextra-", ".apk", cache);
                phase = "network";
                fetch(file, new URL(source), size, digest);
                phase = "verify";
                check();
                verify(file, version);
                check();
                phase = "install";
                commit(file);
            } catch (Exception failure) {
                final String error = cancelled ? "cancelled" : "verify".equals(failure.getMessage()) ? "verify" :
                        "permission".equals(failure.getMessage()) ? "permission" : phase;
                activity.runOnUiThread(new Runnable() { public void run() { finish(Job.this, error); } });
            } finally {
                if (file != null) file.delete();
            }
        }

        private void fetch(File file, URL url, long size, String digest) throws Exception {
            for (int hop = 0; hop < 5 && allowed(url); hop++) {
                check();
                HttpsURLConnection c = (HttpsURLConnection) url.openConnection();
                connection = c;
                try {
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    c.setInstanceFollowRedirects(false);
                    c.setUseCaches(false);
                    c.setRequestProperty("Accept-Encoding", "identity");
                    c.setRequestProperty("User-Agent", "ReadExtra-update");
                    int status = c.getResponseCode();
                    if (status >= 300 && status < 400 && c.getHeaderField("Location") != null) {
                        url = new URL(url, c.getHeaderField("Location"));
                        continue;
                    }
                    if (status != 200) throw new IOException();
                    if (c.getContentLengthLong() >= 0 && c.getContentLengthLong() != size) throw new IOException("verify");
                    MessageDigest hash = MessageDigest.getInstance("SHA-256");
                    try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
                        byte[] buffer = new byte[65536];
                        long done = 0, last = 0;
                        int n;
                        while ((n = in.read(buffer)) >= 0) {
                            check();
                            done += n;
                            if (done > size) throw new IOException("verify");
                            out.write(buffer, 0, n);
                            hash.update(buffer, 0, n);
                            long now = android.os.SystemClock.elapsedRealtime();
                            if (now - last >= 150 || done == size) {
                                MainActivity.emit("update-progress", new JSONObject().put("done", done));
                                last = now;
                            }
                        }
                        if (done != size) throw new IOException("verify");
                    }
                    byte[] expected = new byte[32];
                    for (int i = 0; i < expected.length; i++)
                        expected[i] = (byte) Integer.parseInt(digest.substring(i * 2, i * 2 + 2), 16);
                    if (!MessageDigest.isEqual(expected, hash.digest())) throw new IOException("verify");
                    return;
                } finally { connection = null; c.disconnect(); }
            }
            throw new IOException("verify");
        }

        @SuppressWarnings("deprecation")
        private void verify(File file, String version) throws Exception {
            PackageManager pm = activity.getPackageManager();
            PackageInfo installed = pm.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNATURES);
            PackageInfo apk = pm.getPackageArchiveInfo(file.getAbsolutePath(), PackageManager.GET_SIGNATURES);
            if (apk == null || !installed.packageName.equals(apk.packageName) || !version.equals(apk.versionName) ||
                    apk.versionCode <= installed.versionCode || apk.signatures == null || apk.signatures.length == 0 ||
                    !Arrays.equals(apk.signatures, installed.signatures)) throw new IOException("verify");
        }

        private void commit(File file) throws Exception {
            PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(activity.getPackageName());
            params.setSize(file.length());
            if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            sessionId = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(sessionId)) {
                try (InputStream in = new FileInputStream(file);
                     OutputStream out = session.openWrite("base.apk", 0, file.length())) {
                    byte[] buffer = new byte[65536];
                    int n;
                    while ((n = in.read(buffer)) >= 0) { check(); out.write(buffer, 0, n); }
                    session.fsync(out);
                }
                check();
                Intent callback = new Intent(activity, UpdateResult.class).setAction("com.acriz.readextra.UPDATE_RESULT");
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pending = PendingIntent.getBroadcast(activity, sessionId, callback, flags);
                check();
                session.commit(pending.getIntentSender());
                committed = true;
                MainActivity.emit("update-progress", new JSONObject().put("stage", "confirm"));
            } finally {
                if (!committed) installer.abandonSession(sessionId);
            }
        }
    }
}

