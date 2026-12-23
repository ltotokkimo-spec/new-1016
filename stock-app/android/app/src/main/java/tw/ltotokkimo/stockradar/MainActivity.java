package tw.ltotokkimo.stockradar;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdaterPlugin.class);
        registerPlugin(TextOcrPlugin.class);
        registerPlugin(ClipPlugin.class);
        registerPlugin(AlertsPlugin.class);
        registerPlugin(HoldSyncPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
