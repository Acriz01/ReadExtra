package com.acriz.readextra;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Waits for the browser to come back from a sign-in page. Only this phone can
 * reach the address; it answers once and closes after five minutes.
 */
final class Loopback implements AutoCloseable {
    interface Opener { void open(String url); }
    static final class Answer { String redirect, code, error; }
    private final ServerSocket server;

    Loopback() throws IOException { server = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1")); }
    @Override public void close() { try { server.close(); } catch (IOException ignored) { } }

    Answer await(String url, String state, String done, Opener opener) throws IOException {
        Answer answer = new Answer();
        answer.redirect = "http://127.0.0.1:" + server.getLocalPort();
        long until = System.currentTimeMillis() + 300000;
        opener.open(url.replace("{redirect}", URLEncoder.encode(answer.redirect, "UTF-8")));
        try {
            while (true) {
                server.setSoTimeout((int) Math.max(1, until - System.currentTimeMillis()));
                try (Socket socket = server.accept()) {
                    socket.setSoTimeout(10000);
                    BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                    String first = in.readLine();
                    for (String line = first; line != null && !line.isEmpty(); ) line = in.readLine();
                    Map<String, String> query = query(first);
                    boolean ours = state.equals(query.get("state"));
                    String page = "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>ReadExtra</title>"
                            + "<body style=\"font:18px sans-serif;margin:20vh auto;max-width:24em;padding:1em\">" + done.replace("&", "&amp;").replace("<", "&lt;");
                    byte[] body = ours ? page.getBytes(StandardCharsets.UTF_8) : new byte[0];
                    OutputStream out = socket.getOutputStream();
                    out.write(("HTTP/1.1 " + (ours ? "200 OK" : "404 Not Found") + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                    out.write(body);
                    out.flush();
                    if (!ours) continue; // e.g. the browser asking for an icon
                    answer.code = query.get("code");
                    answer.error = query.get("error");
                    return answer;
                } catch (SocketTimeoutException e) {
                    if (System.currentTimeMillis() >= until) throw new IOException("timeout");
                }
            }
        } catch (IOException e) {
            throw server.isClosed() ? new IOException("cancelled") : e;
        } finally { close(); }
    }
    private static Map<String, String> query(String request) throws IOException {
        Map<String, String> out = new HashMap<>();
        if (request == null) return out;
        String[] parts = request.split(" ");
        int at = parts.length > 1 ? parts[1].indexOf('?') : -1;
        if (at < 0 || !parts[1].substring(0, at).equals("/")) return out;
        for (String pair : parts[1].substring(at + 1).split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) out.put(pair.substring(0, eq), URLDecoder.decode(pair.substring(eq + 1), "UTF-8"));
        }
        return out;
    }
}
