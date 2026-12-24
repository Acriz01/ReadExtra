package com.acriz.readextra;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads aloud. As a foreground service with a media session it carries on with
 * the screen off, and obeys the lock screen, headsets and incoming calls.
 *
 * Plugin voices are played by the page; for those the service only "holds" the
 * place: same notification, same buttons, and the presses go to the page.
 */
public final class SpeechService extends Service {
    private static final String CHANNEL = "speech", TAG = "ReadExtra";
    private static final int NOTICE = 1, PRELOAD = 3;
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final AudioAttributes SOUND = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();

    // the engine outlives the service, so that voices can be listed beforehand
    private static TextToSpeech tts;
    private static boolean ttsReady;
    private static final List<Runnable> whenReady = new ArrayList<>();

    private static SpeechService instance;
    private static final SpeechQueue queue = new SpeechQueue();
    private static JSONObject request;

    private boolean hold, playing, resumeAfterLoss;
    private int run, queued;
    private MediaSession session;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private PowerManager.WakeLock wake;
    private AudioTrack silence;
    private JSONObject texts = new JSONObject();
    private String title = "", author = "";
    private float rate = 1;

    // ---- commands from the page (main thread)
    static void command(Context context, String name, JSONObject p) throws JSONException {
        switch (name) {
            case "voices": listVoices(context); return;
            case "start":
            case "hold": {
                boolean hold = name.equals("hold");
                if (hold && instance != null && instance.hold) { instance.describe(p); instance.setPlaying(p.optBoolean("playing", true)); return; }
                if (!hold) {
                    queue.clear();
                    queue.add(items(p.getJSONArray("items")));
                    JSONObject at = p.getJSONObject("at");
                    queue.seek(at.getInt("s"), at.getInt("i"));
                }
                request = p.put("hold", hold);
                if (Build.VERSION.SDK_INT >= 33 && context instanceof MainActivity
                        && context.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED)
                    ((MainActivity) context).requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 2);
                if (instance != null) instance.begin();
                else context.startForegroundService(new Intent(context, SpeechService.class));
                return;
            }
            case "append": queue.add(items(p.getJSONArray("items"))); if (instance != null) instance.fill(); return;
            case "finish": queue.complete(); if (instance != null) instance.fill(); return;
        }
        if (instance == null) return;
        switch (name) {
            case "pause": instance.pause(); break;
            case "resume": instance.resume(); break;
            case "skip": instance.skip(p.getInt("by")); break;
            case "rate": instance.rate = (float) p.getDouble("rate"); instance.again(); break;
            case "voice": useVoice(p.getString("voice")); instance.again(); break;
            case "stop":
            case "release": instance.quit(); break;
        }
    }
    private static List<SpeechQueue.Item> items(JSONArray list) throws JSONException {
        List<SpeechQueue.Item> out = new ArrayList<>(list.length());
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            out.add(new SpeechQueue.Item(item.getInt("s"), item.getInt("i"), item.getString("t")));
        }
        return out;
    }
    private static void tell(String type, Object... pairs) {
        try {
            JSONObject payload = new JSONObject().put("type", type);
            for (int i = 0; i < pairs.length; i += 2) payload.put((String) pairs[i], pairs[i + 1]);
            MainActivity.emit("speech", payload);
        } catch (JSONException ignored) { }
    }

    // ---- the system's voices
    private static void withEngine(Context context, Runnable job) {
        if (ttsReady) { job.run(); return; }
        whenReady.add(job);
        if (tts != null) return;
        tts = new TextToSpeech(context.getApplicationContext(), new TextToSpeech.OnInitListener() {
            @Override public void onInit(final int status) {
                main.post(new Runnable() {
                    @Override public void run() {
                        if (status == TextToSpeech.SUCCESS) {
                            ttsReady = true;
                            tts.setAudioAttributes(SOUND);
                            for (Runnable waiting : new ArrayList<>(whenReady)) waiting.run();
                        } else {
                            tts = null;
                            tell("voices", "voices", new JSONArray());
                            tell("error", "message", "TextToSpeech");
                            if (instance != null) instance.quit();
                        }
                        whenReady.clear();
                    }
                });
            }
        });
    }
    private static void listVoices(Context context) {
        withEngine(context, new Runnable() {
            @Override public void run() {
                JSONArray list = new JSONArray();
                try {
                    Set<Voice> voices = tts.getVoices();
                    if (voices != null) for (Voice voice : voices) {
                        Set<String> features = voice.getFeatures();
                        if (features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                        list.put(new JSONObject().put("id", voice.getName()).put("name", voice.getName()).put("lang", voice.getLocale().toLanguageTag()));
                    }
                    // some engines only know languages, not single voices
                    if (list.length() == 0) for (Locale locale : new Locale[] { Locale.TAIWAN, Locale.CHINA, Locale.US })
                        if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE)
                            list.put(new JSONObject().put("id", "lang:" + locale.toLanguageTag()).put("name", locale.getDisplayName()).put("lang", locale.toLanguageTag()));
                } catch (Exception e) { Log.w(TAG, "voices", e); }
                tell("voices", "voices", list);
            }
        });
    }
    private static void useVoice(String id) {
        if (!ttsReady || id == null || id.isEmpty()) return;
        try {
            if (id.startsWith("lang:")) { tts.setLanguage(Locale.forLanguageTag(id.substring(5))); return; }
            for (Voice voice : tts.getVoices()) if (voice.getName().equals(id)) { tts.setVoice(voice); return; }
        } catch (Exception e) { Log.w(TAG, "voice", e); }
    }

    // ---- life of the service
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onCreate() {
        super.onCreate();
        instance = this;
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ReadExtra:speech");
        wake.setReferenceCounted(false);
        session = new MediaSession(this, "ReadExtra");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { press("play"); }
            @Override public void onPause() { press("pause"); }
            @Override public void onStop() { press("stop"); }
            @Override public void onSkipToNext() { press("next"); }
            @Override public void onSkipToPrevious() { press("previous"); }
        }, main);
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    }
    @Override public int onStartCommand(Intent intent, int flags, int id) {
        String action = intent == null ? null : intent.getAction();
        if (action != null) { press(action); return START_NOT_STICKY; }
        // must be on screen within seconds, or Android ends the app
        if (request != null) try { describe(request); } catch (JSONException ignored) { }
        showForeground();
        if (request == null) quit(); else begin();
        return START_NOT_STICKY;
    }
    private void showForeground() {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTICE, notice(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTICE, notice());
    }
    /** The app was swiped away: stop, as people expect. */
    @Override public void onTaskRemoved(Intent intent) { quit(); }
    @Override public void onDestroy() {
        silence();
        if (tts != null) tts.stop();
        run++;
        try { unregisterReceiver(unplugged); } catch (IllegalArgumentException ignored) { }
        if (focus != null) audio.abandonAudioFocusRequest(focus);
        if (wake.isHeld()) wake.release();
        session.release();
        instance = null;
        super.onDestroy();
    }
    private void quit() {
        boolean told = playing;
        playing = false;
        run++;
        if (tts != null) tts.stop();
        silence();
        if (told && !hold) tell("state", "playing", false);
        stopForeground(true);
        stopSelf();
    }

    private void describe(JSONObject p) throws JSONException {
        title = p.optString("title");
        author = p.optString("author");
        if (p.has("texts")) texts = p.getJSONObject("texts");
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, author).build());
    }
    private void begin() {
        final JSONObject p = request;
        try { describe(p); } catch (JSONException ignored) { }
        hold = p.optBoolean("hold");
        run++;
        if (!claimSound()) { tell("error", "message", "audio focus"); quit(); return; }
        if (hold) { setPlaying(p.optBoolean("playing", true)); return; }
        rate = (float) p.optDouble("rate", 1);
        withEngine(this, new Runnable() {
            @Override public void run() {
                if (instance != SpeechService.this) return;
                useVoice(p.optString("voice"));
                tts.setOnUtteranceProgressListener(progress);
                speakFromHere();
            }
        });
    }

    // ---- speaking
    private void speakFromHere() {
        run++;
        tts.stop();
        tts.setSpeechRate(rate);
        queued = queue.position();
        setPlaying(true);
        fill();
    }
    /** Keeps a few sentences waiting in the engine, so there are no gaps. */
    private void fill() {
        if (hold || !playing || !ttsReady) return;
        if (queue.needsMore()) tell("need");
        while (queued < queue.size() && queued < queue.position() + PRELOAD) {
            int result = tts.speak(queue.get(queued).text, TextToSpeech.QUEUE_ADD, new Bundle(), run + ":" + queued);
            if (result != TextToSpeech.SUCCESS) { tell("error", "message", "TextToSpeech"); pause(); return; }
            queued++;
        }
        if (queue.finished()) { setPlaying(false); tell("state", "playing", false); tell("end"); }
    }
    private final UtteranceProgressListener progress = new UtteranceProgressListener() {
        private void later(final String id, final boolean done, final boolean failed) {
            main.post(new Runnable() {
                @Override public void run() {
                    String[] parts = id.split(":");
                    if (instance != SpeechService.this || Integer.parseInt(parts[0]) != run) return;
                    int index = Integer.parseInt(parts[1]);
                    if (done) { queue.moveTo(index + 1); fill(); return; }
                    if (failed) { tell("error", "message", "TextToSpeech"); pause(); return; }
                    queue.moveTo(index);
                    SpeechQueue.Item item = queue.current();
                    if (item != null) tell("position", "s", item.section, "i", item.index);
                    // renewed with every sentence, so it can never stay on by accident
                    wake.acquire(10 * 60 * 1000L);
                }
            });
        }
        @Override public void onStart(String id) { later(id, false, false); }
        @Override public void onDone(String id) { later(id, true, false); }
        @Override public void onError(String id) { later(id, false, true); }
        @Override public void onError(String id, int code) { later(id, false, true); }
    };
    private void again() { if (playing && ttsReady && !hold) speakFromHere(); }
    private void skip(int by) {
        if (!queue.skip(by)) return;
        if (playing) speakFromHere();
        else tell("position", "s", queue.current().section, "i", queue.current().index);
    }
    private void pause() {
        resumeAfterLoss = false;
        if (hold) { command("pause"); return; }
        run++;
        if (tts != null) tts.stop();
        setPlaying(false);
        tell("state", "playing", false);
    }
    private void resume() {
        if (hold) { command("play"); return; }
        if (!claimSound()) return;
        if (ttsReady) speakFromHere();
        tell("state", "playing", true);
    }

    // ---- buttons on the lock screen, the notification and the headset
    private void press(String action) {
        if (hold) { command(action); return; }
        switch (action) {
            case "play": if (!playing) resume(); break;
            case "pause": if (playing) pause(); break;
            case "toggle": if (playing) pause(); else resume(); break;
            case "next": skip(1); break;
            case "previous": skip(-1); break;
            case "stop": quit(); tell("stopped"); break;
        }
    }
    private void command(String action) {
        // the page knows "toggle", "next", "previous" and "stop"
        String name = action;
        if (action.equals("play")) { if (playing) return; name = "toggle"; }
        if (action.equals("pause")) { if (!playing) return; name = "toggle"; }
        try { MainActivity.emit("speech-command", new JSONObject().put("action", name)); } catch (JSONException ignored) { }
    }

    // ---- getting along with other sounds
    private boolean claimSound() {
        if (focus == null) focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(SOUND)
                .setWillPauseWhenDucked(true).setOnAudioFocusChangeListener(new AudioManager.OnAudioFocusChangeListener() {
                    @Override public void onAudioFocusChange(int change) {
                        if (change == AudioManager.AUDIOFOCUS_GAIN) {
                            if (resumeAfterLoss && !playing) { resumeAfterLoss = false; resume(); }
                        } else if (playing) {
                            boolean soon = change != AudioManager.AUDIOFOCUS_LOSS;
                            pause();
                            // a call or a navigation voice: go on afterwards
                            resumeAfterLoss = soon;
                        }
                    }
                }, main).build();
        return audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_FAILED;
    }
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { if (playing) pause(); }
    };

    private void setPlaying(boolean value) {
        playing = value;
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .setState(value ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, value ? 1 : 0).build());
        session.setActive(true);
        if (value) { if (!hold) playSilence(); wake.acquire(10 * 60 * 1000L); }
        else { silence(); if (wake.isHeld()) wake.release(); }
        showForeground();
    }
    /**
     * The voice itself is played by the speech engine, another app. Headset
     * buttons go to the app that makes sound, so this one plays silence.
     */
    private void playSilence() {
        if (silence != null) return;
        try {
            int hz = 8000;
            silence = new AudioTrack.Builder().setAudioAttributes(SOUND).setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(hz * 2)
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(hz).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).build();
            silence.write(new byte[hz * 2], 0, hz * 2);
            silence.setLoopPoints(0, hz, -1);
            silence.play();
        } catch (RuntimeException e) { Log.w(TAG, "silence", e); silence(); }
    }
    private void silence() {
        if (silence == null) return;
        try { silence.release(); } catch (RuntimeException ignored) { }
        silence = null;
    }

    // ---- notification
    private Notification.Action action(String name, int icon, String label) {
        PendingIntent intent = PendingIntent.getService(this, name.hashCode(), new Intent(this, SpeechService.class).setAction(name), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, intent).build();
    }
    private Notification notice() {
        NotificationManager notices = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(CHANNEL, texts.optString("channel", "ReadExtra"), NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        notices.createNotificationChannel(channel);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_reading).setContentTitle(title).setContentText(author)
                .setContentIntent(open).setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(playing).setShowWhen(false)
                .addAction(action("previous", android.R.drawable.ic_media_previous, texts.optString("previous")))
                .addAction(playing ? action("pause", android.R.drawable.ic_media_pause, texts.optString("pause")) : action("play", android.R.drawable.ic_media_play, texts.optString("play")))
                .addAction(action("next", android.R.drawable.ic_media_next, texts.optString("next")))
                .addAction(action("stop", android.R.drawable.ic_menu_close_clear_cancel, texts.optString("stop")))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2)).build();
    }
}
