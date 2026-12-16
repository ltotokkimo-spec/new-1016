package tw.ltotokkimo.stockradar;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 原生剪貼簿（11/14）：網頁的 navigator.clipboard.readText() 在 App 內嵌網頁裡，沒有按按鈕時會被拒絕，
 * 所以「從 Claude App 複製回覆、回到金雷達自動載入」要用原生的方式讀。
 * Android 10 起只有畫面在前景且拿到焦點的 App 讀得到；has() 不會讀內容（不會跳出「已從剪貼簿貼上」的系統提示），
 * 網頁端先用 has() 等到拿到焦點，再用 read() 讀一次。
 */
@CapacitorPlugin(name = "Clip")
public class ClipPlugin extends Plugin {
    private ClipboardManager cm() {
        return (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
    }

    /** App 從背景回到前景：通知網頁端（不靠網頁自己的 visibilitychange，那個在有些手機上不一定會觸發） */
    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        notifyListeners("resume", new JSObject());
    }

    @PluginMethod
    public void has(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject r = new JSObject();
            boolean has = false;
            try {
                ClipboardManager m = cm();
                // 不另外檢查「主畫面有沒有焦點」：系統自己會判斷這個 App 能不能讀（鍵盤、文字選單佔著焦點時主畫面沒有焦點，但系統仍允許）
                has = m != null && m.hasPrimaryClip();
            } catch (Exception e) { /* 當作沒有 */ }
            r.put("has", has);
            r.put("focus", getActivity().hasWindowFocus());
            call.resolve(r);
        });
    }

    @PluginMethod
    public void read(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject r = new JSObject();
            String text = "";
            try {
                ClipboardManager m = cm();
                ClipData c = m == null ? null : m.getPrimaryClip();
                if (c != null && c.getItemCount() > 0) {
                    CharSequence s = c.getItemAt(0).coerceToText(getContext());
                    if (s != null) text = s.toString();
                }
            } catch (Exception e) { /* 讀不到就回空字串 */ }
            r.put("text", text);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        final String text = call.getString("text", "");
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager m = cm();
                if (m == null) { call.reject("沒有剪貼簿"); return; }
                m.setPrimaryClip(ClipData.newPlainText("金雷達", text));
                call.resolve();
            } catch (Exception e) {
                call.reject("寫入剪貼簿失敗：" + e.getMessage());
            }
        });
    }

    /**
     * 12/17：把提問直接送進 Claude App（Android 分享 ACTION_SEND 指定給 Claude），使用者只要按送出。
     * 提問太長時網址（?q=）放不下，分享不受這個限制。沒裝 Claude App 就改開網址（url），都不行回 none。
     * pkg 預設 Claude App；模擬器測試時換成模擬器裡有的分享目標。
     */
    @PluginMethod
    public void sendTo(PluginCall call) {
        final String text = call.getString("text", "");
        final String pkg = call.getString("pkg", "com.anthropic.claude");
        final String url = call.getString("url", null);
        getActivity().runOnUiThread(() -> {
            JSObject r = new JSObject();
            String via = "none";
            try {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                i.setPackage(pkg);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(i);
                via = "share";
            } catch (Exception e) {
                if (url != null) {
                    try {
                        Intent v = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        v.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getActivity().startActivity(v);
                        via = "url";
                    } catch (Exception e2) { /* 都開不了 */ }
                }
            }
            r.put("via", via);
            call.resolve(r);
        });
    }
}
