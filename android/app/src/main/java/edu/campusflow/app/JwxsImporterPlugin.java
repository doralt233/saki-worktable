package edu.campusflow.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.speech.RecognizerIntent;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

@CapacitorPlugin(name = "JwxsImporter")
public class JwxsImporterPlugin extends Plugin {

    private File pendingExportFile;
    @PluginMethod
    public void openImporter(PluginCall call) {
        String url = call.getString("url", "https://jwxs.tcu.edu.cn/");
        Intent intent = new Intent(getContext(), JwxsWebViewActivity.class);
        intent.putExtra(JwxsWebViewActivity.EXTRA_URL, url);
        intent.putExtra("examMode", Boolean.TRUE.equals(call.getBoolean("exam", false)));
        startActivityForResult(call, intent, "handleImporterResult");
    }

    @ActivityCallback
    private void handleImporterResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("User canceled JWXS import");
            return;
        }

        Intent data = result.getData();
        String resultType = data.getStringExtra(JwxsWebViewActivity.RESULT_TYPE);

        if (JwxsWebViewActivity.RESULT_TYPE_DIAGNOSTIC.equals(resultType)) {
            String snapshotJson = null;
            String filePath = data.getStringExtra(JwxsWebViewActivity.RESULT_DIAGNOSTIC_FILE_PATH);
            if (filePath != null && !filePath.isEmpty()) {
                File tempFile = new File(filePath);
                try {
                    byte[] bytes = readAllBytes(tempFile);
                    snapshotJson = new String(bytes, StandardCharsets.UTF_8);
                } catch (Exception ignored) {
                } finally {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }
            }
            if (snapshotJson == null || snapshotJson.isEmpty()) {
                snapshotJson = data.getStringExtra(JwxsWebViewActivity.RESULT_DIAGNOSTIC_JSON);
            }
            if (snapshotJson == null || snapshotJson.isEmpty()) {
                call.reject("Empty diagnostic snapshot payload");
                return;
            }

            try {
                JSONObject raw = new JSONObject(snapshotJson);
                JSObject diagnostic = new JSObject();
                diagnostic.put("pageUrl", raw.optString("pageUrl", ""));
                diagnostic.put("title", raw.optString("title", ""));
                diagnostic.put("framesCount", raw.optInt("framesCount", 1));

                JSONArray rawTables = raw.optJSONArray("sanitizedTablesHtml");
                JSArray tablesArr = new JSArray();
                if (rawTables != null) {
                    for (int i = 0; i < rawTables.length(); i++) {
                        tablesArr.put(rawTables.optString(i, ""));
                    }
                }
                diagnostic.put("sanitizedTablesHtml", tablesArr);
                String sanitizedApiJson = raw.optString("sanitizedApiJson", "");
                if (!sanitizedApiJson.isEmpty()) {
                    diagnostic.put("sanitizedApiJson", sanitizedApiJson);
                }

                JSObject ret = new JSObject();
                ret.put("resultType", "diagnostic");
                ret.put("diagnostic", diagnostic);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Failed to serialize diagnostic snapshot", e);
            }
            return;
        }

        String extractFilePath = data.getStringExtra(JwxsWebViewActivity.RESULT_EXTRACT_FILE_PATH);
        if (extractFilePath != null && !extractFilePath.isEmpty()) {
            File extractTemp = new File(extractFilePath);
            try {
                byte[] bytes = readAllBytes(extractTemp);
                JSONObject raw = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                JSObject ret = new JSObject();
                ret.put("pageUrl", raw.optString("pageUrl", ""));
                ret.put("title", raw.optString("title", ""));
                JSONArray rawArr = raw.optJSONArray("tablesHtml");
                JSArray tablesArr = new JSArray();
                if (rawArr != null) {
                    for (int i = 0; i < rawArr.length(); i++) {
                        tablesArr.put(rawArr.optString(i, ""));
                    }
                }
                ret.put("tablesHtml", tablesArr);
                String fallbackHtml = raw.optString("fallbackHtml", "");
                String rawText = raw.optString("rawText", "");
                if (!fallbackHtml.isEmpty()) {
                    ret.put("fallbackHtml", fallbackHtml);
                }
                if (!rawText.isEmpty()) {
                    ret.put("rawText", rawText);
                }
                if (raw.optBoolean("preferAi", false)) {
                    ret.put("preferAi", true);
                }
                String pageScreenshotDataUrl = raw.optString("pageScreenshotDataUrl", "");
                if (!pageScreenshotDataUrl.isEmpty()) {
                    ret.put("pageScreenshotDataUrl", pageScreenshotDataUrl);
                }
                call.resolve(ret);
                return;
            } catch (Exception e) {
                call.reject("Failed to serialize extracted schedule payload", e);
                return;
            } finally {
                //noinspection ResultOfMethodCallIgnored
                extractTemp.delete();
            }
        }

        String pageUrl = data.getStringExtra(JwxsWebViewActivity.RESULT_PAGE_URL);
        String title = data.getStringExtra(JwxsWebViewActivity.RESULT_TITLE);
        String tablesJson = data.getStringExtra(JwxsWebViewActivity.RESULT_TABLES_JSON);
        String fallbackHtml = data.getStringExtra(JwxsWebViewActivity.RESULT_FALLBACK_HTML);
        String rawText = data.getStringExtra(JwxsWebViewActivity.RESULT_RAW_TEXT);

        try {
            JSObject ret = new JSObject();
            ret.put("pageUrl", pageUrl != null ? pageUrl : "");
            ret.put("title", title != null ? title : "");
            JSONArray rawArr = tablesJson != null ? new JSONArray(tablesJson) : new JSONArray();
            JSArray tablesArr = new JSArray();
            for (int i = 0; i < rawArr.length(); i++) {
                tablesArr.put(rawArr.getString(i));
            }
            ret.put("tablesHtml", tablesArr);
            if (fallbackHtml != null && !fallbackHtml.isEmpty()) {
                ret.put("fallbackHtml", fallbackHtml);
            }
            if (rawText != null && !rawText.isEmpty()) {
                ret.put("rawText", rawText);
            }
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to serialize extracted schedule payload", e);
        }
    }

    private String sanitizeFileName(String rawName) {
        String base = rawName != null ? rawName.trim() : "";
        if (base.isEmpty()) {
            base = "campus-flow-export.txt";
        }
        String sanitized = base.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]+", "-");
        return sanitized.isEmpty() ? "campus-flow-export.txt" : sanitized;
    }

    private String sanitizeMimeType(String rawMime, String fileName) {
        String lowerName = fileName != null ? fileName.toLowerCase() : "";
        String cleaned = rawMime != null ? rawMime.split(";")[0].trim() : "";
        if (cleaned.isEmpty() || "application/octet-stream".equalsIgnoreCase(cleaned)) {
            if (lowerName.endsWith(".json")) return "application/json";
            if (lowerName.endsWith(".ics")) return "text/calendar";
            if (lowerName.endsWith(".html") || lowerName.endsWith(".htm")) return "text/html";
            return "text/plain";
        }
        return cleaned;
    }

    @PluginMethod
    public void saveTextFile(PluginCall call) {
        String safeName = sanitizeFileName(
            call.getString("defaultName", "jwxs-diagnostic-snapshot.json")
        );
        String content = call.getString("content", "");
        String cleanMime = sanitizeMimeType(
            call.getString("mimeType", "application/json"),
            safeName
        );
        byte[] payload = (content != null ? content : "").getBytes(StandardCharsets.UTF_8);

        // Preferred on Android 10+ (API 29+): write directly into public Download/小祥工作表 via MediaStore (no storage permission needed)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = getContext().getContentResolver();
            Uri insertedUri = null;
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, cleanMime);
                values.put(
                    MediaStore.MediaColumns.RELATIVE_PATH,
                    Environment.DIRECTORY_DOWNLOADS + File.separator + "小祥工作表"
                );
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                insertedUri = resolver.insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values
                );
                if (insertedUri != null) {
                    try (OutputStream os = resolver.openOutputStream(insertedUri, "wt")) {
                        if (os != null) {
                            os.write(payload);
                            os.flush();
                        } else {
                            throw new IllegalStateException("Empty MediaStore output stream");
                        }
                    }
                    ContentValues doneValues = new ContentValues();
                    doneValues.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(insertedUri, doneValues, null, null);

                    JSObject res = new JSObject();
                    res.put("ok", true);
                    res.put("filePath", insertedUri.toString());
                    res.put("displayPath", "Download/小祥工作表/" + safeName);
                    call.resolve(res);
                    return;
                }
            } catch (Exception mediaErr) {
                if (insertedUri != null) {
                    try {
                        resolver.delete(insertedUri, null, null);
                    } catch (Exception ignored) {}
                }
                // Fall back to SAF ACTION_CREATE_DOCUMENT below
            }
        } else {
            // Android 9 and below: save under app-scoped external Downloads directory without extra permissions
            try {
                File baseDir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (baseDir == null) {
                    baseDir = new File(getContext().getFilesDir(), "downloads");
                }
                File targetDir = new File(baseDir, "小祥工作表");
                if (!targetDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    targetDir.mkdirs();
                }
                File outFile = new File(targetDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(payload);
                    fos.flush();
                }
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("filePath", outFile.getAbsolutePath());
                res.put("displayPath", outFile.getAbsolutePath());
                call.resolve(res);
                return;
            } catch (Exception legacyErr) {
                // Fall back to SAF below
            }
        }

        if (pendingExportFile != null && pendingExportFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            pendingExportFile.delete();
        }

        try {
            pendingExportFile = new File(
                getContext().getCacheDir(),
                "pending-export-" + System.currentTimeMillis() + ".tmp"
            );
            try (FileOutputStream fos = new FileOutputStream(pendingExportFile)) {
                fos.write(payload);
            }

            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            // Always use */* in SAF fallback so Android file pickers never crash on custom MIME types like text/calendar
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_TITLE, safeName);
            startActivityForResult(call, intent, "handleSaveTextFileResult");
        } catch (Exception e) {
            if (pendingExportFile != null && pendingExportFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                pendingExportFile.delete();
                pendingExportFile = null;
            }
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", e.getMessage() != null ? e.getMessage() : "Failed to initiate file save");
            call.resolve(res);
        }
    }

    @PluginMethod
    public void shareTextFile(PluginCall call) {
        String safeName = sanitizeFileName(
            call.getString("defaultName", "jwxs-diagnostic-snapshot.json")
        );
        String content = call.getString("content", "");
        String cleanMime = sanitizeMimeType(
            call.getString("mimeType", "application/json"),
            safeName
        );
        byte[] payload = (content != null ? content : "").getBytes(StandardCharsets.UTF_8);

        try {
            File shareDir = new File(getContext().getCacheDir(), "shared");
            if (!shareDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                shareDir.mkdirs();
            }
            File shareFile = new File(shareDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(shareFile)) {
                fos.write(payload);
                fos.flush();
            }

            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                shareFile
            );
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(cleanMime);
            sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(sendIntent, "分享或导出文件");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("filePath", uri.toString());
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", e.getMessage() != null ? e.getMessage() : "Failed to share file");
            call.resolve(res);
        }
    }

    @ActivityCallback
    private void handleSaveTextFileResult(PluginCall call, ActivityResult result) {
        File sourceFile = pendingExportFile;
        pendingExportFile = null;

        if (call == null) {
            if (sourceFile != null && sourceFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                sourceFile.delete();
            }
            return;
        }

        try {
            if (
                result.getResultCode() != Activity.RESULT_OK ||
                result.getData() == null ||
                result.getData().getData() == null
            ) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("canceled", true);
                call.resolve(res);
                return;
            }

            if (sourceFile == null || !sourceFile.exists()) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", "Export buffer missing");
                call.resolve(res);
                return;
            }

            Uri targetUri = result.getData().getData();
            byte[] payload = readAllBytes(sourceFile);

            OutputStream os = null;
            try {
                try {
                    os = getContext().getContentResolver().openOutputStream(targetUri, "wt");
                } catch (IllegalArgumentException ignored) {
                    os = null;
                }
                if (os == null) {
                    os = getContext().getContentResolver().openOutputStream(targetUri);
                }
                if (os == null) {
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("error", "Cannot open output stream for selected file");
                    call.resolve(res);
                    return;
                }
                os.write(payload);
                os.flush();
            } finally {
                if (os != null) {
                    try {
                        os.close();
                    } catch (Exception ignored) {}
                }
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("filePath", targetUri.toString());
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", e.getMessage() != null ? e.getMessage() : "Failed to write file");
            call.resolve(res);
        } finally {
            if (sourceFile != null && sourceFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                sourceFile.delete();
            }
        }
    }

    private byte[] readAllBytes(File file) throws Exception {
        try (
            FileInputStream fis = new FileInputStream(file);
            ByteArrayOutputStream bos = new ByteArrayOutputStream()
        ) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        }
    }

    @PluginMethod
    public void recognizeImage(PluginCall call) {
        String imageBase64 = call.getString("imageBase64", "");
        if (imageBase64 == null || imageBase64.isEmpty()) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("engine", "mlkit");
            res.put("lines", new JSArray());
            res.put("error", "Empty imageBase64 payload");
            call.resolve(res);
            return;
        }

        String cleaned = imageBase64;
        int commaIdx = cleaned.indexOf(",");
        if (cleaned.startsWith("data:") && commaIdx >= 0) {
            cleaned = cleaned.substring(commaIdx + 1);
        }

        byte[] decoded;
        try {
            decoded = Base64.decode(cleaned, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("engine", "mlkit");
            res.put("lines", new JSArray());
            res.put("error", "Invalid base64 image");
            call.resolve(res);
            return;
        }

        final Bitmap bitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
        if (bitmap == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("engine", "mlkit");
            res.put("lines", new JSArray());
            res.put("error", "Failed to decode bitmap");
            call.resolve(res);
            return;
        }

        TextRecognizer recognizer = TextRecognition.getClient(
            new ChineseTextRecognizerOptions.Builder().build()
        );
        InputImage image = InputImage.fromBitmap(bitmap, 0);

        recognizer.process(image)
            .addOnSuccessListener(visionText -> {
                JSArray linesArr = new JSArray();
                for (Text.TextBlock block : visionText.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        JSArray wordsArr = new JSArray();
                        for (Text.Element el : line.getElements()) {
                            Rect box = el.getBoundingBox();
                            if (box == null) continue;
                            JSObject wObj = new JSObject();
                            wObj.put("text", el.getText());
                            wObj.put("x", box.left);
                            wObj.put("y", box.top);
                            wObj.put("width", box.width());
                            wObj.put("height", box.height());
                            wordsArr.put(wObj);
                        }
                        JSObject lObj = new JSObject();
                        lObj.put("text", line.getText());
                        lObj.put("words", wordsArr);
                        linesArr.put(lObj);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("engine", "mlkit");
                ret.put("lines", linesArr);
                bitmap.recycle();
                call.resolve(ret);
            })
            .addOnFailureListener(e -> {
                bitmap.recycle();
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("engine", "mlkit");
                ret.put("lines", new JSArray());
                ret.put("error", e.getMessage() != null ? e.getMessage() : "ML Kit OCR failed");
                call.resolve(ret);
            });
    }

    @PluginMethod
    public void startVoiceInput(PluginCall call) {
        String prompt = call.getString("prompt", "请说出你的备忘需求");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(
            RecognizerIntent.EXTRA_LANGUAGE_MODEL,
            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
        );
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        try {
            startActivityForResult(call, intent, "handleVoiceInputResult");
        } catch (ActivityNotFoundException e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("unsupported", true);
            res.put("error", "当前设备未安装系统语音识别服务，请使用系统输入法语音输入或手动输入");
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", e.getMessage() != null ? e.getMessage() : "启动语音输入失败");
            call.resolve(res);
        }
    }

    @ActivityCallback
    private void handleVoiceInputResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("canceled", true);
            call.resolve(res);
            return;
        }
        ArrayList<String> matches = result
            .getData()
            .getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        String text = (matches != null && !matches.isEmpty() && matches.get(0) != null)
            ? matches.get(0).trim()
            : "";
        JSObject res = new JSObject();
        res.put("ok", !text.isEmpty());
        res.put("text", text);
        if (text.isEmpty()) {
            res.put("error", "未识别到语音内容，请重试");
        }
        call.resolve(res);
    }

    @PluginMethod
    public void aiChatCompletions(PluginCall call) {
        String urlStr = call.getString("url", "");
        String apiKey = call.getString("apiKey", "");
        JSObject bodyObj = call.getObject("body");
        String bodyStr = bodyObj != null ? bodyObj.toString() : "{}";

        if (
            urlStr == null ||
            !(urlStr.toLowerCase().startsWith("http://") || urlStr.toLowerCase().startsWith("https://"))
        ) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("status", 0);
            res.put("body", "");
            res.put("error", "仅支持 http:// 或 https:// API 地址");
            call.resolve(res);
            return;
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr.trim());
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                if (apiKey != null && !apiKey.trim().isEmpty()) {
                    conn.setRequestProperty("Authorization", "Bearer " + apiKey.trim());
                }

                byte[] outBytes = bodyStr.getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(outBytes);
                    os.flush();
                }

                int status = conn.getResponseCode();
                InputStream stream = status >= 200 && status < 400
                    ? conn.getInputStream()
                    : conn.getErrorStream();
                String respBody = "";
                if (stream != null) {
                    try (ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                        byte[] buf = new byte[4096];
                        int n;
                        while ((n = stream.read(buf)) != -1) {
                            bos.write(buf, 0, n);
                        }
                        respBody = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                    } finally {
                        try {
                            stream.close();
                        } catch (Exception ignored) {}
                    }
                }

                boolean isOk = status >= 200 && status < 300;
                JSObject res = new JSObject();
                res.put("ok", isOk);
                res.put("status", status);
                res.put("body", respBody);
                if (!isOk) {
                    res.put("error", "HTTP " + status);
                }
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("status", 0);
                res.put("body", "");
                res.put("error", e instanceof java.net.SocketTimeoutException ? "请求超时" :
                    e.getClass().getSimpleName() + ": " + (e.getMessage() != null ? e.getMessage() : "网络请求失败"));
                call.resolve(res);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }).start();
    }

    @PluginMethod
    public void openDownload(PluginCall call) {
        Uri url = Uri.parse(call.getString("url", "").trim());
        String scheme = url.getScheme();
        String host = url.getHost();
        if ((!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme))
            || host == null
            || host.trim().isEmpty()) {
            call.reject("无效的下载链接");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, url));
            call.resolve();
        } catch (Exception e) {
            call.reject("请使用浏览器打开下载链接", e);
        }
    }
}
