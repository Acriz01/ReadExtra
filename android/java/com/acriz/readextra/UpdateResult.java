package com.acriz.readextra;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Explicit, non-exported PackageInstaller callback. */
public final class UpdateResult extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        MainActivity.updateResult(intent);
    }
}
