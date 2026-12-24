package com.acriz.readextra;

import java.util.ArrayList;
import java.util.List;

/** The sentences to speak and the place in them. Free of Android classes. */
final class SpeechQueue {
    static final class Item {
        final int section, index;
        final String text;
        Item(int section, int index, String text) { this.section = section; this.index = index; this.text = text; }
    }
    private static final int LOW = 150;
    private final List<Item> items = new ArrayList<>();
    private int at;
    private boolean complete, asked;

    void clear() { items.clear(); at = 0; complete = false; asked = false; }
    void add(List<Item> more) { items.addAll(more); asked = false; }
    void complete() { complete = true; }
    boolean isComplete() { return complete; }
    int position() { return at; }
    int size() { return items.size(); }
    Item get(int i) { return i >= 0 && i < items.size() ? items.get(i) : null; }
    Item current() { return get(at); }
    void moveTo(int i) { at = Math.max(0, Math.min(items.size(), i)); }
    void seek(int section, int index) {
        for (int i = 0; i < items.size(); i++) {
            Item item = items.get(i);
            if (item.section == section && item.index >= index) { at = i; return; }
        }
        at = 0;
    }
    boolean skip(int by) {
        int target = at + by;
        if (target < 0 || target >= items.size()) return false;
        at = target;
        return true;
    }
    /** True once each time the queue runs low, so more text is asked for only once. */
    boolean needsMore() {
        if (complete || asked || items.size() - at > LOW) return false;
        asked = true;
        return true;
    }
    boolean finished() { return at >= items.size() && complete; }
}
