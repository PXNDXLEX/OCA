package com.ocarinastudio.app12h;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppOrientationPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Allow physical rotation via sensor even if Android system auto-rotate is disabled
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
    }
}
