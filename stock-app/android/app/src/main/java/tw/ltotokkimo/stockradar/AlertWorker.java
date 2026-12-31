package tw.ltotokkimo.stockradar;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 背景檢查持股（AlertsPlugin 排程，每 15 分鐘一次）：只在台北時間週一到週五 9:00～15:00 抓證交所即時價。
 * 跌破停損：盤中 9:00～13:35 檢查。達標離場（12/14 使用者：改成收盤後才判斷）：只在 13:35～15:00 用收盤價檢查。
 * 跌破停損：現價 ≤ 停損價（停損價不高於均價時）。
 * 達標離場：獲利 ≥ 門檻（我的實單 +10%、雙引擎實單 +30%，App 用 tp 傳來）且現價跌破 5 日線（現價 < 前 4 天收盤平均），或停損價高於均價（停利價）且現價 ≤ 停利價。
 * 同一個帳戶、同一檔、同一種警示，一天只通知一次。和 App 畫面上的紅綠燈用同一套條件。
 */
public class AlertWorker extends Worker {
    static final String CHANNEL = "holding_alerts";

    public AlertWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        TimeZone tz = TimeZone.getTimeZone("Asia/Taipei");
        Calendar now = Calendar.getInstance(tz);
        int dow = now.get(Calendar.DAY_OF_WEEK), hm = now.get(Calendar.HOUR_OF_DAY) * 100 + now.get(Calendar.MINUTE);
        if (dow == Calendar.SATURDAY || dow == Calendar.SUNDAY || hm < 900 || hm > 1500) return Result.success();
        boolean intraday = hm <= 1335, closed = hm >= 1335; // 13:30 收盤，13:35 之後證交所的成交價就是收盤價
        SharedPreferences sp = AlertsPlugin.prefs(ctx);
        if (!AlertsPlugin.granted(ctx) && !lineOn(sp)) return Result.success();
        try {
            JSONArray items = new JSONArray(sp.getString("items", "[]"));
            if (items.length() == 0) return Result.success();
            StringBuilder ch = new StringBuilder();
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String key = it.optString("ex", "tse") + "_" + it.getString("code") + ".tw";
                if (ch.indexOf(key) >= 0) continue;
                if (ch.length() > 0) ch.append('|');
                ch.append(key);
            }
            SimpleDateFormat df = new SimpleDateFormat("yyyyMMdd", Locale.US);
            df.setTimeZone(tz);
            String today = df.format(now.getTime());
            Map<String, Double> px = fetchPrices(ch.toString(), today);
            SharedPreferences.Editor ed = sp.edit();
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String code = it.getString("code");
                Double p = px.get(code);
                if (p == null || !(p > 0)) continue;
                double avg = it.optDouble("avg", 0), stop = it.optDouble("stop", 0), ma4 = it.optDouble("ma4", Double.NaN);
                String acctKey = it.optString("acct");
                String acct = "dual".equals(acctKey) ? "雙引擎實單" : "turn".equals(acctKey) ? "剛轉強實單" : "hold".equals(acctKey) ? "持股" : "我的實單";
                String name = it.optString("name", code);
                // 持股頁新加入（12/21）：停損＝max(成本×0.92, 加入後最高×0.88)；最高價用 App 傳來的與背景看過的較大者，每輪往上更新；每檔每次加入只通知一次；通知文字不放股數與成本
                if ("hold".equals(acctKey)) {
                    String since = it.optString("since", "");
                    String pk = "hpk_" + code + "_" + since;
                    double peak = Math.max(Math.max(it.optDouble("peak", 0), (double) sp.getFloat(pk, 0f)), p);
                    ed.putFloat(pk, (float) peak);
                    if (!intraday || avg <= 0) continue;
                    boolean trail = peak * 0.88 > avg * 0.92;
                    double hs = Math.max(avg * 0.92, peak * 0.88);
                    if (p <= hs) send(ctx, sp, ed, "once", "hold" + code + since + "stop", "⚠ 移動停損・" + name,
                            String.format(Locale.US, "%s %s 現價 %s ≤ 停損 %s（%s）。只是提醒，不會自動賣出", name, code, fmt(p), fmt(hs), trail ? "加入後最高 −12%" : "成本 −8%"));
                    continue;
                }
                // 剛轉強實單（12/3）：停損＝買進價 −8%（App 算好傳來，永遠低於均價）；另一個賣出條件是持有滿 20 個交易日後跌破 20 日線（age、ma20 由 App 每天傳來），沒有「獲利 10% 跌破 5 日線」那條
                if ("turn".equals(acctKey)) {
                    double ma20 = it.optDouble("ma20", Double.NaN), age = it.optDouble("age", Double.NaN);
                    // 1/1：收盤漲到均價 +30% 提醒先賣一半（half＝這一輪還沒賣過）；同一輪持有只通知一次
                    if (closed && it.optBoolean("half", false) && avg > 0 && p / avg - 1 >= 0.30 - 1e-9) send(ctx, sp, ed, "once", acctKey + code + it.optString("since", "") + "half", "💰 " + acct + "：" + name + " 漲 30%，可先賣一半",
                            String.format(Locale.US, "%s %s 收盤 %s，比均價 %s 高 %+.1f%%。只是提醒，不會自動賣出；剩下的照移動停損", name, code, fmt(p), fmt(avg), (p / avg - 1) * 100));
                    if (!intraday) continue;
                    if (stop > 0 && p <= stop) send(ctx, sp, ed, today, acctKey + code + "stop", "⚠ " + acct + "：" + name + " 跌破停損",
                            String.format(Locale.US, "%s %s 現價 %s ≤ 停損 %s（買進價 −8%% 或最高價 −12%% 的移動停損，均價 %s）", name, code, fmt(p), fmt(stop), fmt(avg)));
                    else if (!Double.isNaN(age) && age >= 20 && !Double.isNaN(ma20) && ma20 > 0 && p < ma20) send(ctx, sp, ed, today, acctKey + code + "trend", "🔴 " + acct + "：" + name + " 滿 20 天跌破 20 日線",
                            String.format(Locale.US, "%s %s 現價 %s 跌破 20 日線 %s（已持有 %d 天，均價 %s）", name, code, fmt(p), fmt(ma20), (int) age, fmt(avg)));
                    continue;
                }
                boolean lock = stop > avg && avg > 0;
                boolean stopHit = intraday && !lock && stop > 0 && p <= stop;
                boolean tpHit = closed && (avg > 0 && p / avg - 1 >= it.optDouble("tp", 0.10) && !Double.isNaN(ma4) && p < ma4) || (closed && lock && p <= stop);
                if (stopHit) send(ctx, sp, ed, today, it.optString("acct") + code + "stop", "⚠ " + acct + "：" + name + " 跌破停損",
                        String.format(Locale.US, "%s %s 現價 %s ≤ 停損 %s（均價 %s）", name, code, fmt(p), fmt(stop), fmt(avg)));
                if (tpHit) send(ctx, sp, ed, today, it.optString("acct") + code + "tp", "🔴 " + acct + "：" + name + " 達標離場",
                        String.format(Locale.US, "%s %s 收盤 %s，%s（均價 %s）", name, code, fmt(p),
                                lock && p <= stop ? "跌破停利價 " + fmt(stop) : String.format(Locale.US, "獲利 %+.1f%% 且跌破 5 日線", (p / avg - 1) * 100), fmt(avg)));
            }
            ed.apply();
        } catch (Exception e) {
            return Result.success(); // 網路或資料問題：下一輪再試，不要讓系統一直重排
        }
        return Result.success();
    }

    static String fmt(double x) { return x >= 100 ? String.format(Locale.US, "%.1f", x) : String.format(Locale.US, "%.2f", x); }

    /** 證交所即時價：成交價 z（沒成交時是 "-"，改用最佳買價第一檔） */
    static Map<String, Double> fetchPrices(String exCh, String today) throws Exception {
        Map<String, Double> out = new HashMap<>();
        URL u = new URL("https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=" + java.net.URLEncoder.encode(exCh, "UTF-8"));
        HttpURLConnection c = (HttpURLConnection) u.openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(15000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0");
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
            String line; while ((line = r.readLine()) != null) sb.append(line);
        } finally { c.disconnect(); }
        JSONArray arr = new JSONObject(sb.toString()).optJSONArray("msgArray");
        if (arr == null) return out;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject q = arr.getJSONObject(i);
            String qd = q.optString("d");
            if (qd.length() == 8 && !qd.equals(today)) continue; // 休市日（國定假日、颱風）證交所回的是上一個交易日的價格，不能拿來通知
            double p = num(q.optString("z"));
            if (!(p > 0)) { JSONObject t = q.optJSONObject("trade"); if (t != null && t.optString("t").compareTo("09:00:00") >= 0) p = num(t.optString("z")); } // 12/29：最後一筆成交
            if (!(p > 0)) { String b = q.optString("b"); p = num(b.contains("_") ? b.substring(0, b.indexOf('_')) : b); }
            if (p > 0) out.put(q.optString("c"), p);
        }
        return out;
    }
    static double num(String s) { try { return Double.parseDouble(s); } catch (Exception e) { return Double.NaN; } }

    static boolean lineOn(SharedPreferences sp) {
        return sp.getBoolean("line_on", false) && !sp.getString("line_token", "").isEmpty() && !sp.getString("line_uid", "").isEmpty();
    }

    /** LINE 官方帳號 Messaging API push：回傳 {HTTP 狀態碼, 錯誤說明}；"0" 表示沒設定或連不上 */
    static String[] pushLine(Context ctx, String text) {
        SharedPreferences sp = AlertsPlugin.prefs(ctx);
        String token = sp.getString("line_token", ""), uid = sp.getString("line_uid", "");
        if (token.isEmpty() || uid.isEmpty()) return new String[] { "0", "還沒填權杖或 User ID" };
        HttpURLConnection c = null;
        try {
            JSONObject msg = new JSONObject().put("type", "text").put("text", text);
            JSONObject body = new JSONObject().put("to", uid).put("messages", new JSONArray().put(msg));
            c = (HttpURLConnection) new URL("https://api.line.me/v2/bot/message/push").openConnection();
            c.setConnectTimeout(15000); c.setReadTimeout(15000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            c.setRequestProperty("Authorization", "Bearer " + token);
            try (java.io.OutputStream os = c.getOutputStream()) { os.write(body.toString().getBytes("UTF-8")); }
            int code = c.getResponseCode();
            String err = "";
            if (code != 200 && c.getErrorStream() != null) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getErrorStream(), "UTF-8"))) { String l; while ((l = r.readLine()) != null) sb.append(l); }
                err = new JSONObject(sb.toString()).optString("message", sb.toString());
            }
            return new String[] { String.valueOf(code), err };
        } catch (Exception e) {
            return new String[] { "0", String.valueOf(e.getMessage()) };
        } finally { if (c != null) c.disconnect(); }
    }

    static void send(Context ctx, SharedPreferences sp, SharedPreferences.Editor ed, String today, String key, String title, String body) {
        String k = "sent_" + key;
        if (today.equals(sp.getString(k, ""))) return;
        ed.putString(k, today);
        if (lineOn(sp)) pushLine(ctx, title + "\n" + body);
        if (!AlertsPlugin.granted(ctx)) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "持股警示（達標離場／跌破停損）", NotificationManager.IMPORTANCE_HIGH));
        }
        Intent open = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, key.hashCode(), open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.radar_icon)
                .setContentTitle(title).setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true).setContentIntent(pi);
        try { NotificationManagerCompat.from(ctx).notify(key.hashCode(), b.build()); } catch (SecurityException e) { /* 沒有通知權限 */ }
    }
}
