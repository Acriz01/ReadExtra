package com.acriz.readextra;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.EOFException;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.GZIPInputStream;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * A small HTTP client. Android's own one refuses methods that NAS boxes
 * (PROPFIND) and Google Drive (PATCH) need.
 */
final class Http {
    static final class Response implements AutoCloseable {
        int status;
        final Map<String, String> headers = new LinkedHashMap<>();
        InputStream body;
        private Socket socket;
        @Override public void close() { try { socket.close(); } catch (IOException ignored) { } }
    }

    static Response send(String method, String address, Map<String, String> headers, byte[] body) throws IOException {
        for (int hop = 0; hop < 6; hop++) {
            Response response = once(method, new URL(address), headers, body);
            String location = response.headers.get("location");
            if (response.status < 300 || response.status > 399 || response.status == 304 || location == null) return response;
            response.close();
            URL from = new URL(address), to = new URL(from, location);
            // never hand a password on to another server
            if (!to.getHost().equalsIgnoreCase(from.getHost())) {
                headers = new LinkedHashMap<>(headers);
                headers.remove("Authorization");
                headers.remove("authorization");
            }
            address = to.toString();
            if (response.status == 303) { method = "GET"; body = null; }
        }
        throw new IOException("too many redirects");
    }

    private static Response once(String method, URL url, Map<String, String> headers, byte[] body) throws IOException {
        boolean secure = url.getProtocol().equals("https");
        if (!secure && !url.getProtocol().equals("http")) throw new IOException("only http and https addresses are allowed");
        if (!method.matches("[A-Z]+")) throw new IOException("bad method");
        int port = url.getPort() > 0 ? url.getPort() : url.getDefaultPort();
        Socket socket = new Socket();
        socket.connect(new InetSocketAddress(url.getHost(), port), 15000);
        socket.setSoTimeout(180000);
        if (secure) {
            SSLSocket tls = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(socket, url.getHost(), port, true);
            // also checks that the certificate belongs to this server
            SSLParameters parameters = tls.getSSLParameters();
            parameters.setEndpointIdentificationAlgorithm("HTTPS");
            tls.setSSLParameters(parameters);
            tls.startHandshake();
            socket = tls;
        }
        StringBuilder head = new StringBuilder();
        String path = url.getFile().isEmpty() ? "/" : url.getFile();
        head.append(method).append(' ').append(ascii(path)).append(" HTTP/1.1\r\nHost: ").append(url.getHost());
        if (url.getPort() > 0) head.append(':').append(port);
        head.append("\r\nConnection: close\r\nUser-Agent: ReadExtra\r\nAccept-Encoding: gzip\r\n");
        for (Map.Entry<String, String> header : headers.entrySet()) {
            String name = header.getKey(), value = header.getValue();
            if (!name.matches("[A-Za-z0-9-]+") || value.matches("(?s).*[\r\n].*")) throw new IOException("bad header");
            if (!name.equalsIgnoreCase("host") && !name.equalsIgnoreCase("content-length") && !name.equalsIgnoreCase("connection"))
                head.append(name).append(": ").append(value).append("\r\n");
        }
        if (body != null) head.append("Content-Length: ").append(body.length).append("\r\n");
        OutputStream out = socket.getOutputStream();
        out.write(head.append("\r\n").toString().getBytes(StandardCharsets.UTF_8));
        if (body != null) out.write(body);
        out.flush();

        InputStream in = new BufferedInputStream(socket.getInputStream(), 32768);
        Response response = new Response();
        response.socket = socket;
        do {
            String[] status = line(in).split(" ", 3);
            if (status.length < 2) throw new IOException("not a web server");
            response.status = Integer.parseInt(status[1]);
            response.headers.clear();
            for (String line; !(line = line(in)).isEmpty(); ) {
                int colon = line.indexOf(':');
                if (colon > 0) response.headers.put(line.substring(0, colon).trim().toLowerCase(Locale.ROOT), line.substring(colon + 1).trim());
            }
        } while (response.status >= 100 && response.status < 200);

        String length = response.headers.get("content-length");
        if (method.equals("HEAD") || response.status == 204 || response.status == 304) response.body = new ByteArrayInputStream(new byte[0]);
        else if ("chunked".equalsIgnoreCase(response.headers.get("transfer-encoding"))) response.body = new Chunked(in);
        else response.body = length == null ? in : new Fixed(in, Long.parseLong(length));
        if ("gzip".equalsIgnoreCase(response.headers.get("content-encoding"))) response.body = new GZIPInputStream(response.body);
        return response;
    }

    private static String ascii(String path) {
        StringBuilder out = new StringBuilder();
        for (byte b : path.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xff;
            if (c > 32 && c < 127) out.append((char) c); else out.append(String.format("%%%02X", c));
        }
        return out.toString();
    }
    private static String line(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        for (int c; (c = in.read()) != '\n'; ) {
            if (c < 0) throw new EOFException("the connection was closed");
            if (c != '\r') out.write(c);
            if (out.size() > 65536) throw new IOException("header too long");
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static final class Fixed extends FilterInputStream {
        private long left;
        Fixed(InputStream in, long length) { super(in); left = length; }
        @Override public int read() throws IOException { byte[] b = new byte[1]; return read(b, 0, 1) < 0 ? -1 : b[0] & 0xff; }
        @Override public int read(byte[] b, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = in.read(b, off, (int) Math.min(len, left));
            if (n < 0) throw new EOFException("the connection was closed");
            left -= n;
            return n;
        }
    }
    private static final class Chunked extends FilterInputStream {
        private long left = 0;
        private boolean first = true, done;
        Chunked(InputStream in) { super(in); }
        @Override public int read() throws IOException { byte[] b = new byte[1]; return read(b, 0, 1) < 0 ? -1 : b[0] & 0xff; }
        @Override public int read(byte[] b, int off, int len) throws IOException {
            if (done) return -1;
            if (left == 0) {
                if (!first) line(in);
                first = false;
                left = Long.parseLong(line(in).split(";")[0].trim(), 16);
                if (left == 0) { done = true; return -1; }
            }
            int n = in.read(b, off, (int) Math.min(len, left));
            if (n < 0) throw new EOFException("the connection was closed");
            left -= n;
            return n;
        }
    }
    private Http() {}
}
