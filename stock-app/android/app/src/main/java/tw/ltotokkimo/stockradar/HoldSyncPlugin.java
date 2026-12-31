package tw.ltotokkimo.stockradar;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * 持股自動同步到使用者的私人庫（12/23 使用者同意）：手機 → GitHub 私人庫的 holdings.json。
 * 12/24 使用者同意：另外讀同一個庫的 holdings-pending.json（待確認的持股變更），只讀不寫；要不要套用由使用者在畫面上決定。
 * 金鑰只存在這支手機的 App 私有儲存區：不傳回網頁端、不進備份匯出、不寫進 log（log 只有例外的類別名稱），錯誤只回代碼（例外訊息可能帶到標頭內容，所以不回傳）。
 * 每次上傳前都先確認庫是私人的，不是就不上傳。
 */
@CapacitorPlugin(name = "HoldSync")
public class HoldSyncPlugin extends Plugin {
    static final String PREFS = "radar_holdsync";
    static final String API = "https://api.github.com/repos/";
    static final String FILE = "holdings.json";
    static final String PENDING = "holdings-pending.json";
    static final String PNL = "pnl.json"; // 1/1 使用者：損益表，只讀不寫
    static final Pattern REPO = Pattern.compile("[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}");
    static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_]{20,255}");
    private final ExecutorService pool = Executors.newSingleThreadExecutor(); // 一次只跑一個，不會兩次上傳互相蓋掉

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private JSObject info() {
        SharedPreferences sp = prefs(getContext());
        JSObject r = new JSObject();
        r.put("tokenSet", !sp.getString("token", "").isEmpty());
        r.put("repo", sp.getString("repo", ""));
        return r;
    }

    @PluginMethod
    public void info(PluginCall call) { call.resolve(info()); }

    @PluginMethod
    public void configure(PluginCall call) {
        String token = call.getString("token"), repo = call.getString("repo");
        if (token != null && !TOKEN.matcher(token.trim()).matches()) { call.reject("bad_token"); return; }
        if (repo != null && !REPO.matcher(repo.trim()).matches()) { call.reject("bad_repo"); return; }
        SharedPreferences.Editor ed = prefs(getContext()).edit();
        if (token != null) ed.putString("token", token.trim());
        if (repo != null) ed.putString("repo", repo.trim());
        ed.commit();
        call.resolve(info());
    }

    @PluginMethod
    public void clear(PluginCall call) {
        prefs(getContext()).edit().remove("token").commit();
        call.resolve(info());
    }

    @PluginMethod
    public void test(PluginCall call) { pool.execute(() -> call.resolve(result(checkRepo()))); }

    @PluginMethod
    public void push(PluginCall call) {
        final String json = call.getString("json", "");
        pool.execute(() -> call.resolve(result(upload(json))));
    }

    /** 沒有這個檔回 none；內容只交給畫面顯示，不寫 log */
    @PluginMethod
    public void pending(PluginCall call) { read(call, PENDING); }

    @PluginMethod
    public void pnl(PluginCall call) { read(call, PNL); }

    private void read(PluginCall call, String file) {
        pool.execute(() -> {
            String c = checkRepo();
            if (!"ok".equals(c)) { call.resolve(result(c)); return; }
            try {
                Res r = call("GET", "/contents/" + file, null);
                if (r.code != 200) { call.resolve(result(r.code == 404 ? "none" : codeOf(r))); return; }
                JSObject o = result("ok");
                o.put("json", new String(Base64.decode(r.body.getString("content"), Base64.DEFAULT), "UTF-8"));
                call.resolve(o);
            } catch (org.json.JSONException | IllegalArgumentException e) { call.resolve(result("bad_data")); }
            catch (Exception e) { call.resolve(result(net(e))); }
        });
    }

    /** 連不上時只記例外的「類別名稱」（查原因用）；絕不記訊息內容，訊息可能帶到標頭 */
    private static String net(Exception e) {
        Throwable c = e.getCause();
        android.util.Log.w("HoldSync", "net " + e.getClass().getSimpleName() + (c != null ? " / " + c.getClass().getSimpleName() : ""));
        return "net";
    }

    private static JSObject result(String code) {
        JSObject r = new JSObject();
        r.put("ok", "ok".equals(code));
        r.put("code", code);
        return r;
    }

    private static class Res { int code; JSONObject body = new JSONObject(); }

    /** 庫連得到、而且是私人的才回 ok */
    private String checkRepo() {
        SharedPreferences sp = prefs(getContext());
        if (sp.getString("token", "").isEmpty() || sp.getString("repo", "").isEmpty()) return "unset";
        try {
            Res r = call("GET", "", null);
            if (r.code != 200) return codeOf(r);
            if (!r.body.optBoolean("private", false)) return "public"; // 沒有 private 欄位也當成公開，寧可不傳
            return "ok";
        } catch (Exception e) { return net(e); }
    }

    private String upload(String json) {
        try { new JSONObject(json); } catch (Exception e) { return "bad_data"; }
        String c = checkRepo();
        if (!"ok".equals(c)) return c;
        try {
            for (int i = 0; ; i++) {
                Res cur = call("GET", "/contents/" + FILE, null);
                if (cur.code != 200 && cur.code != 404) return codeOf(cur);
                JSONObject b = new JSONObject().put("message", "holdings sync").put("content", Base64.encodeToString(json.getBytes("UTF-8"), Base64.NO_WRAP));
                if (cur.code == 200) b.put("sha", cur.body.getString("sha"));
                Res r = call("PUT", "/contents/" + FILE, b.toString());
                if (r.code == 200 || r.code == 201) return "ok";
                if ((r.code == 409 || r.code == 422) && i == 0) continue; // 剛好有別的更新：重新讀 sha 再試一次
                // 庫看得到、寫不進去：金鑰沒有 Contents 寫入權限（fine-grained 回 403 或 404）
                return (r.code == 403 && !limited(r)) || r.code == 404 ? "no_write" : codeOf(r);
            }
        } catch (Exception e) { return net(e); }
    }

    private static boolean limited(Res r) { return r.body.optString("message", "").toLowerCase().contains("rate limit"); }
    private static String codeOf(Res r) { return r.code == 403 && limited(r) ? "429" : String.valueOf(r.code); }

    private Res call(String method, String path, String body) throws Exception {
        SharedPreferences sp = prefs(getContext());
        HttpURLConnection c = (HttpURLConnection) new URL(API + sp.getString("repo", "") + path).openConnection();
        try {
            c.setInstanceFollowRedirects(false); // 庫改名會轉址：不跟過去，請使用者改設定
            c.setUseCaches(false);
            c.setConnectTimeout(15000); c.setReadTimeout(20000);
            c.setRequestMethod(method);
            c.setRequestProperty("Accept", "application/vnd.github+json");
            c.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
            c.setRequestProperty("User-Agent", "stock-app");
            c.setRequestProperty("Authorization", "Bearer " + sp.getString("token", ""));
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes("UTF-8")); }
            }
            Res r = new Res();
            r.code = c.getResponseCode();
            InputStream in = r.code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(in, "UTF-8"))) { String l; while ((l = br.readLine()) != null) sb.append(l); }
                try { r.body = new JSONObject(sb.toString()); } catch (Exception e) { /* 不是 JSON：只看狀態碼 */ }
            }
            return r;
        } finally { c.disconnect(); }
    }
}
