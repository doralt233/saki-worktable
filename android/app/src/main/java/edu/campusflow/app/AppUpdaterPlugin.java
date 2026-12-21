package edu.campusflow.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final int MAX_REDIRECTS = 6;
    private static final int CONNECT_TIMEOUT_MS = 10000;
    private static final int READ_TIMEOUT_MS = 20000;
    private static final String USER_AGENT =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36 SakiWorktable/2.4.1";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService fetchExecutor = Executors.newCachedThreadPool();
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final AtomicBoolean downloading = new AtomicBoolean(false);

    private static class CancelledException extends IOException {
        CancelledException() {
            super("Cancelled");
        }
    }

    private File getUpdateFile(String rawName) {
        String safeName = (rawName == null || rawName.trim().isEmpty())
            ? "SakiWorktable-update.apk"
            : rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safeName.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            safeName = safeName + ".apk";
        }
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return new File(dir, safeName);
    }

    private void emitProgress(
        int progress,
        long downloaded,
        long total,
        String sourceUrl,
        int attempt,
        int totalAttempts,
        String stage
    ) {
        JSObject payload = new JSObject();
        payload.put("progress", progress);
        payload.put("downloadedBytes", downloaded);
        payload.put("totalBytes", total);
        if (sourceUrl != null) {
            payload.put("sourceUrl", sourceUrl);
        }
        if (attempt > 0) {
            payload.put("attempt", attempt);
        }
        if (totalAttempts > 0) {
            payload.put("totalAttempts", totalAttempts);
        }
        if (stage != null) {
            payload.put("stage", stage);
        }
        notifyListeners("downloadProgress", payload);
    }

    private HttpURLConnection openFollowingRedirects(String startUrl) throws IOException {
        String current = startUrl;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            if (cancelled.get()) {
                throw new CancelledException();
            }
            URL url = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            conn.setRequestProperty(
                "Accept",
                "application/vnd.android.package-archive, application/octet-stream, */*"
            );
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("Redirect without Location header");
                }
                current = new URL(url, location).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new IOException("HTTP " + code);
            }
            return conn;
        }
        throw new IOException("Too many redirects");
    }

    private boolean isValidApkZip(File file) {
        if (!file.exists() || file.length() < 1024) return false;
        try (FileInputStream fis = new FileInputStream(file)) {
            int b0 = fis.read();
            int b1 = fis.read();
            return b0 == 0x50 && b1 == 0x4B; // 'P', 'K'
        } catch (IOException ignored) {
            return false;
        }
    }

    private String normalizeSha256(String raw) {
        if (raw == null) return null;
        String cleaned = raw.trim().toLowerCase(Locale.ROOT);
        return cleaned.matches("^[0-9a-f]{64}$") ? cleaned : null;
    }

    private String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private List<String> collectCandidateUrls(PluginCall call) {
        Set<String> unique = new LinkedHashSet<>();
        JSArray urlsArray = call.getArray("urls");
        if (urlsArray != null) {
            for (int i = 0; i < urlsArray.length(); i++) {
                String item = urlsArray.optString(i, "").trim();
                if (item.startsWith("http://") || item.startsWith("https://")) {
                    unique.add(item);
                }
            }
        }
        String singleUrl = call.getString("url", "").trim();
        if (singleUrl.startsWith("http://") || singleUrl.startsWith("https://")) {
            unique.add(singleUrl);
        }
        return new ArrayList<>(unique);
    }

    private String downloadFromSingleUrl(
        String sourceUrl,
        File tempFile,
        String expectedSha256,
        int attempt,
        int totalAttempts
    ) throws Exception {
        HttpURLConnection conn = null;
        try {
            if (tempFile.exists()) {
                tempFile.delete();
            }
            emitProgress(0, 0, -1, sourceUrl, attempt, totalAttempts, "connecting");
            conn = openFollowingRedirects(sourceUrl);
            long total = conn.getContentLengthLong();
            long downloaded = 0;
            int lastPct = -1;
            long lastEmit = 0;

            MessageDigest digest = expectedSha256 != null ? MessageDigest.getInstance("SHA-256") : null;
            emitProgress(0, 0, total, sourceUrl, attempt, totalAttempts, "downloading");

            try (
                InputStream in = new BufferedInputStream(conn.getInputStream());
                FileOutputStream out = new FileOutputStream(tempFile)
            ) {
                byte[] buffer = new byte[16384];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (cancelled.get()) {
                        tempFile.delete();
                        throw new CancelledException();
                    }
                    out.write(buffer, 0, read);
                    if (digest != null) {
                        digest.update(buffer, 0, read);
                    }
                    downloaded += read;
                    long now = System.currentTimeMillis();
                    int pct = total > 0 ? (int) Math.min(99, (downloaded * 100L) / total) : -1;
                    if (pct != lastPct || now - lastEmit >= 250) {
                        lastPct = pct;
                        lastEmit = now;
                        emitProgress(pct, downloaded, total, sourceUrl, attempt, totalAttempts, "downloading");
                    }
                }
                out.flush();
            }

            if (!isValidApkZip(tempFile)) {
                tempFile.delete();
                throw new IOException("返回内容不是有效 APK");
            }

            if (digest != null && expectedSha256 != null) {
                emitProgress(
                    99,
                    downloaded,
                    total > 0 ? total : downloaded,
                    sourceUrl,
                    attempt,
                    totalAttempts,
                    "verifying"
                );
                String actualSha256 = toHex(digest.digest());
                if (!expectedSha256.equals(actualSha256)) {
                    tempFile.delete();
                    throw new IOException("SHA-256 校验未通过");
                }
            }

            emitProgress(
                100,
                downloaded,
                total > 0 ? total : downloaded,
                sourceUrl,
                attempt,
                totalAttempts,
                "downloading"
            );
            return sourceUrl;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private String launchInstaller(File apkFile) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent permIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + ctx.getPackageName())
            );
            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(permIntent);
            return "permission_required";
        }
        Uri contentUri = FileProvider.getUriForFile(
            ctx,
            ctx.getPackageName() + ".fileprovider",
            apkFile
        );
        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(installIntent);
        return "installing";
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelled.set(true);
        call.resolve();
    }

    @PluginMethod
    public void fetchText(PluginCall call) {
        String startUrl = call.getString("url", "").trim();
        if (!startUrl.startsWith("http://") && !startUrl.startsWith("https://")) {
            JSObject bad = new JSObject();
            bad.put("status", 0);
            bad.put("body", "");
            bad.put("error", "Invalid URL");
            call.resolve(bad);
            return;
        }
        int requestedTimeout = call.getInt("timeoutMs", 5000);
        int timeoutMs = Math.max(1500, Math.min(20000, requestedTimeout));
        String accept = call.getString("accept", "application/json, text/plain, */*");

        fetchExecutor.execute(() -> {
            HttpURLConnection conn = null;
            JSObject res = new JSObject();
            try {
                String current = startUrl;
                int code = 0;
                for (int i = 0; i <= MAX_REDIRECTS; i++) {
                    URL url = new URL(current);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setUseCaches(false);
                    conn.setConnectTimeout(timeoutMs);
                    conn.setReadTimeout(timeoutMs);
                    conn.setRequestProperty("User-Agent", USER_AGENT);
                    conn.setRequestProperty("Accept", accept);
                    conn.setRequestProperty("Cache-Control", "no-cache, no-store");
                    conn.setRequestProperty("Pragma", "no-cache");
                    code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            res.put("status", 0);
                            res.put("body", "");
                            res.put("error", "Redirect without Location header");
                            call.resolve(res);
                            return;
                        }
                        current = new URL(url, location).toString();
                        continue;
                    }
                    break;
                }

                if (conn == null) {
                    res.put("status", 0);
                    res.put("body", "");
                    res.put("error", "Too many redirects");
                    call.resolve(res);
                    return;
                }

                InputStream stream = (code >= 200 && code < 400)
                    ? conn.getInputStream()
                    : conn.getErrorStream();
                String body = "";
                if (stream != null) {
                    final int maxBytes = 256 * 1024;
                    try (InputStream in = new BufferedInputStream(stream);
                         ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                        byte[] buf = new byte[4096];
                        int total = 0;
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            int toWrite = Math.min(read, maxBytes - total);
                            if (toWrite > 0) {
                                out.write(buf, 0, toWrite);
                                total += toWrite;
                            }
                            if (total >= maxBytes) break;
                        }
                        body = out.toString(StandardCharsets.UTF_8.name());
                    }
                }
                res.put("status", code);
                res.put("body", body);
                call.resolve(res);
            } catch (Exception err) {
                res.put("status", 0);
                res.put("body", "");
                res.put("error", err.getMessage() != null ? err.getMessage() : "Network error");
                call.resolve(res);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void installDownloaded(PluginCall call) {
        String fileName = call.getString("fileName", "SakiWorktable-update.apk");
        File target = getUpdateFile(fileName);
        if (!isValidApkZip(target)) {
            call.reject("安装包不存在或已损坏，请重新下载");
            return;
        }
        try {
            String status = launchInstaller(target);
            JSObject res = new JSObject();
            res.put("status", status);
            call.resolve(res);
        } catch (Exception err) {
            call.reject("无法拉起系统安装界面：" + err.getMessage(), err);
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        List<String> candidateUrls = collectCandidateUrls(call);
        if (candidateUrls.isEmpty()) {
            call.reject("缺少安装包下载地址");
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            call.reject("正在下载中，请稍候");
            return;
        }
        cancelled.set(false);
        String fileName = call.getString("fileName", "SakiWorktable-update.apk");
        String expectedSha256 = normalizeSha256(call.getString("sha256", null));
        File targetFile = getUpdateFile(fileName);
        File tempFile = new File(targetFile.getParentFile(), targetFile.getName() + ".part");

        executor.execute(() -> {
            try {
                File parent = targetFile.getParentFile();
                if (parent != null && parent.isDirectory()) {
                    File[] oldFiles = parent.listFiles();
                    if (oldFiles != null) {
                        for (File f : oldFiles) {
                            if (!f.equals(tempFile)) {
                                f.delete();
                            }
                        }
                    }
                }

                String succeededUrl = null;
                Exception lastError = null;
                int totalAttempts = candidateUrls.size();

                for (int i = 0; i < totalAttempts; i++) {
                    if (cancelled.get()) {
                        tempFile.delete();
                        call.reject("Cancelled");
                        return;
                    }
                    String candidate = candidateUrls.get(i);
                    try {
                        succeededUrl = downloadFromSingleUrl(
                            candidate,
                            tempFile,
                            expectedSha256,
                            i + 1,
                            totalAttempts
                        );
                        break;
                    } catch (CancelledException ce) {
                        tempFile.delete();
                        call.reject("Cancelled");
                        return;
                    } catch (Exception err) {
                        tempFile.delete();
                        lastError = err;
                    }
                }

                if (succeededUrl == null) {
                    String reason = (lastError != null && lastError.getMessage() != null)
                        ? lastError.getMessage()
                        : "网络异常";
                    call.reject("所有下载线路均失败（共尝试 " + totalAttempts + " 条）：" + reason, lastError);
                    return;
                }

                if (targetFile.exists()) {
                    targetFile.delete();
                }
                if (!tempFile.renameTo(targetFile)) {
                    throw new IOException("重命名安装包失败");
                }

                String status = launchInstaller(targetFile);
                JSObject res = new JSObject();
                res.put("status", status);
                res.put("fileName", targetFile.getName());
                res.put("verifiedSha256", expectedSha256 != null);
                res.put("usedUrl", succeededUrl);
                call.resolve(res);
            } catch (Exception err) {
                tempFile.delete();
                call.reject("下载失败：" + (err.getMessage() != null ? err.getMessage() : "网络异常"), err);
            } finally {
                downloading.set(false);
            }
        });
    }
}
