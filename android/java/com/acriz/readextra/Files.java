package com.acriz.readextra;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Everything that touches the disk. Free of Android classes, so it is tested on a plain JVM. */
final class Files {
    private static final Set<String> BOOKS = new HashSet<>(Arrays.asList(
            "epub", "pdf", "txt", "mobi", "azw", "azw3", "prc", "fb2", "fbz", "cbz", "docx", "docm", "doc"));

    // asking whether these are folders costs a visit to the disk each, and there can be thousands on a memory card
    private static final Set<String> OTHER = new HashSet<>(Arrays.asList(
            "jpg", "jpeg", "png", "gif", "webp", "heic", "dng", "mp4", "mkv", "mov", "avi", "webm", "mp3", "flac", "m4a", "ogg", "opus", "wav",
            "zip", "rar", "7z", "apk", "html", "css", "js", "json", "xml", "db", "log", "xls", "xlsx", "ppt", "pptx", "srt", "ass", "lrc"));
    private static boolean isOther(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 && OTHER.contains(name.substring(dot + 1).toLowerCase(Locale.ROOT));
    }

    static final class Found {
        final String path;
        final long size, modified;
        Found(File file) { path = file.getPath(); size = file.length(); modified = file.lastModified(); }
    }

    /**
     * Where the window and the frames in it may go. Android asks about frames as
     * well: the pages of a book are shown in one, from an address that the app
     * itself made ("blob:"). Everything outside the app stays out of reach.
     */
    static boolean mayShow(String url, boolean wholeWindow, String origin) {
        if (url.equals(origin) || url.startsWith(origin + "/")) return true;
        return !wholeWindow && (url.startsWith("blob:" + origin + "/") || url.equals("about:blank") || url.equals("about:srcdoc"));
    }

    static boolean isBook(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".fb2.zip")) return true;
        int dot = lower.lastIndexOf('.');
        return dot > 0 && BOOKS.contains(lower.substring(dot + 1));
    }

    /** Collects the books below a folder; false when the folder cannot be read at all. */
    static boolean scan(File root, boolean wholePhone, List<Found> out, List<String> unreadable) {
        File[] entries = root.listFiles();
        if (entries == null) return false;
        walk(root, entries, wholePhone, 0, out, unreadable);
        return true;
    }
    private static void walk(File dir, File[] entries, boolean wholePhone, int depth, List<Found> out, List<String> unreadable) {
        for (File file : entries) {
            String name = file.getName();
            // Word keeps a "~$" file beside one that is open
            if (name.startsWith(".") || name.startsWith("~$")) continue;
            // looking at the name first avoids asking the disk about every photo
            if (isBook(name) && file.isFile()) {
                long size = file.length();
                // on a whole phone, tiny text files are logs and licences, not books
                if (size == 0 || wholePhone && size < 10240 && name.toLowerCase(Locale.ROOT).endsWith(".txt")) continue;
                out.add(new Found(file));
            } else if (depth < 24 && !isOther(name) && file.isDirectory()) {
                if (depth == 0 && wholePhone && name.equals("Android")) continue;
                File[] children = file.listFiles();
                if (children != null) walk(file, children, wholePhone, depth + 1, out, unreadable);
                else unreadable.add(file.getPath());
            }
        }
    }

    static List<File> folders(File dir) {
        List<File> out = new ArrayList<>();
        File[] entries = dir.listFiles();
        if (entries != null) for (File file : entries)
            if (!file.getName().startsWith(".") && file.isDirectory()) out.add(file);
        Collections.sort(out, new Comparator<File>() {
            @Override public int compare(File a, File b) { return a.getName().compareToIgnoreCase(b.getName()); }
        });
        return out;
    }
    static int booksIn(File dir) {
        int n = 0;
        String[] names = dir.list();
        if (names != null) for (String name : names) if (isBook(name)) n++;
        return n;
    }

    // ---- small files of the app itself
    static File own(File dir, String name) throws IOException {
        if (!name.matches("[\\w.-]+") || name.contains("..")) throw new IOException("bad name");
        return new File(dir, name);
    }
    static String read(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) { return new String(bytes(in), StandardCharsets.UTF_8); }
    }
    /** Written next to the old file first, so a crash can never leave half a library. */
    static void write(File file, byte[] data) throws IOException {
        File part = new File(file.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(part)) { out.write(data); out.getFD().sync(); }
        if (!part.renameTo(file)) throw new IOException("cannot write " + file.getName());
    }
    static byte[] bytes(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        copy(in, out);
        return out.toByteArray();
    }
    static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[65536];
        for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
    }

    /** A free name for a downloaded book; existing files are never overwritten. */
    static File place(File folder, String filename) throws IOException {
        String clean = filename.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]", "_").replaceAll("[. ]+$", "");
        if (!isBook(clean)) throw new IOException("unsupported file type");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("cannot create folder");
        int dot = clean.lastIndexOf('.');
        File file = new File(folder, clean);
        for (int i = 2; file.exists(); i++) file = new File(folder, clean.substring(0, dot) + " (" + i + ")" + clean.substring(dot));
        return file;
    }

    /** Only a book, and only one that lies inside a folder of the library. */
    static boolean mayDelete(File file, List<String> folders) throws IOException {
        File real = file.getCanonicalFile();
        if (!isBook(real.getName()) || !real.isFile()) return false;
        for (String folder : folders) if (real.getPath().startsWith(new File(folder).getCanonicalPath() + File.separator)) return true;
        return false;
    }

    /** Part of a file as a stream, from `start` up to but not including `end`. */
    static InputStream slice(File file, long start, long end) throws IOException {
        final FileInputStream in = new FileInputStream(file);
        final long length = Math.max(0, Math.min(end, file.length()) - start);
        if (length == 0) { in.close(); return new ByteArrayInputStream(new byte[0]); }
        in.getChannel().position(start);
        return new InputStream() {
            private long left = length;
            @Override public int read() throws IOException {
                if (left <= 0) return -1;
                int b = in.read();
                if (b >= 0) left--;
                return b;
            }
            @Override public int read(byte[] b, int off, int len) throws IOException {
                if (len == 0) return 0;
                if (left <= 0) return -1;
                int n = in.read(b, off, (int) Math.min(len, left));
                if (n > 0) left -= n;
                return n;
            }
            @Override public int available() { return (int) Math.min(left, Integer.MAX_VALUE); }
            @Override public void close() throws IOException { in.close(); }
        };
    }
    private Files() {}
}
