package edu.campusflow.app;

import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.provider.MediaStore;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.text.TextUtils;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.RequiresApi;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public class JwxsWebViewActivity extends AppCompatActivity {

    public static final String EXTRA_URL = "url";
    public static final String RESULT_PAGE_URL = "pageUrl";
    public static final String RESULT_TITLE = "title";
    public static final String RESULT_TABLES_JSON = "tablesHtmlJson";
    public static final String RESULT_FALLBACK_HTML = "fallbackHtml";
    public static final String RESULT_RAW_TEXT = "rawText";
    public static final String RESULT_TYPE = "resultType";
    public static final String RESULT_TYPE_EXTRACT = "extract";
    public static final String RESULT_EXTRACT_FILE_PATH = "extractFilePath";
    public static final String RESULT_TYPE_DIAGNOSTIC = "diagnostic";
    public static final String RESULT_DIAGNOSTIC_FILE_PATH = "diagnosticFilePath";
    public static final String RESULT_DIAGNOSTIC_JSON = "diagnosticJson";

    private static final String DEFAULT_JWXS_URL = "https://jwxs.tcu.edu.cn/";
    private static final String PREFS_NAME = "jwxs_browser_prefs";
    private static final String KEY_KEEP_LOGIN = "keep_login_session";
    private static final String KEY_AUTO_FILL = "auto_fill_account";
    private static final String KEY_ACCOUNTS_ENC = "saved_accounts_enc";
    private static final String KEY_ACCOUNTS_PLAIN = "saved_accounts_plain";
    private static final String KEYSTORE_ALIAS = "campusflow_jwxs_acct_key";
    private static final String DESKTOP_CHROME_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

    private static final String CAPTURE_CREDENTIALS_JS =
        "(function() {" +
        "  try {" +
        "    function isVis(el) {" +
        "      if (!el || el.disabled) return false;" +
        "      var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;" +
        "      return Boolean(r && r.width > 0 && r.height > 0);" +
        "    }" +
        "    function scan(doc) {" +
        "      var pws = Array.from(doc.querySelectorAll('input[type=\"password\"]')).filter(isVis);" +
        "      if (pws.length > 0) {" +
        "        var pw = pws[0];" +
        "        var scope = pw.form || doc;" +
        "        var texts = Array.from(scope.querySelectorAll('input:not([type]), input[type=\"text\"], input[type=\"email\"], input[type=\"tel\"], input[type=\"number\"]')).filter(function(el) {" +
        "          if (!isVis(el)) return false;" +
        "          var h = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();" +
        "          return !/captcha|yzm|code|verify|验证码/.test(h);" +
        "        });" +
        "        var u = texts.find(function(el) {" +
        "          var h = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();" +
        "          return /user|account|name|login|xh|yhm|sno|stu|id|账号|学号|用户名/.test(h);" +
        "        }) || texts[0];" +
        "        var un = u ? String(u.value || '').trim() : '';" +
        "        var pd = String(pw.value || '');" +
        "        if (un || pd) return { found: true, username: un, password: pd };" +
        "      }" +
        "      var frames = Array.from(doc.querySelectorAll('iframe, frame'));" +
        "      for (var i = 0; i < frames.length; i++) {" +
        "        try { if (frames[i].contentDocument) { var r = scan(frames[i].contentDocument); if (r && r.found) return r; } } catch (e) {}" +
        "      }" +
        "      return null;" +
        "    }" +
        "    return JSON.stringify(scan(document) || { found: false });" +
        "  } catch (err) { return JSON.stringify({ found: false }); }" +
        "})();";

    private static final String AJAX_SNIFFER_JS =
        "(function() {" +
        "  try {" +
        "    function recordPayload(win, urlStr, text) {" +
        "      try {" +
        "        if (!text || text.length < 10 || text.length > 600000) return;" +
        "        var isCandidate = text.indexOf('\"kbList\"') >= 0 || text.indexOf('\"xkxx\"') >= 0 || text.indexOf('\"dateList\"') >= 0 || /xskbcx_cxXsgrkb|ajaxStudentSchedule/i.test(String(urlStr || ''));" +
        "        if (!isCandidate) return;" +
        "        var parsed = JSON.parse(text);" +
        "        if (!parsed || typeof parsed !== 'object') return;" +
        "        var valid = (Array.isArray(parsed.kbList) && parsed.kbList.length > 0) || Array.isArray(parsed.xkxx) || Array.isArray(parsed.dateList);" +
        "        if (!valid) return;" +
        "        var list = win.__campusCapturedPayloads || [];" +
        "        if (list.indexOf(text) >= 0) list.splice(list.indexOf(text), 1);" +
        "        list.push(text);" +
        "        if (list.length > 5) list = list.slice(-5);" +
        "        win.__campusCapturedPayloads = list;" +
        "      } catch (e) {}" +
        "    }" +
        "    function installOnWin(win) {" +
        "      try {" +
        "        if (!win || !win.document || win.__campusSnifferInstalled) return;" +
        "        win.__campusSnifferInstalled = true;" +
        "        win.__campusCapturedPayloads = win.__campusCapturedPayloads || [];" +
        "        if (win.XMLHttpRequest && win.XMLHttpRequest.prototype) {" +
        "          var origOpen = win.XMLHttpRequest.prototype.open;" +
        "          var origSend = win.XMLHttpRequest.prototype.send;" +
        "          win.XMLHttpRequest.prototype.open = function(method, url) {" +
        "            this.__campusReqUrl = String(url || '');" +
        "            return origOpen.apply(this, arguments);" +
        "          };" +
        "          win.XMLHttpRequest.prototype.send = function() {" +
        "            var xhr = this;" +
        "            if (xhr.addEventListener) {" +
        "              xhr.addEventListener('load', function() {" +
        "                try {" +
        "                  if ((!xhr.responseType || xhr.responseType === 'text') && typeof xhr.responseText === 'string') {" +
        "                    recordPayload(win, xhr.responseURL || xhr.__campusReqUrl || '', xhr.responseText);" +
        "                  }" +
        "                } catch (e) {}" +
        "              });" +
        "            }" +
        "            return origSend.apply(this, arguments);" +
        "          };" +
        "        }" +
        "        if (typeof win.fetch === 'function') {" +
        "          var origFetch = win.fetch;" +
        "          win.fetch = function(input) {" +
        "            var urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');" +
        "            var p = origFetch.apply(this, arguments);" +
        "            if (p && p.then) {" +
        "              p.then(function(resp) {" +
        "                try {" +
        "                  if (resp && resp.clone) {" +
        "                    resp.clone().text().then(function(t) { recordPayload(win, resp.url || urlStr, t); }).catch(function() {});" +
        "                  }" +
        "                } catch (e) {}" +
        "              }).catch(function() {});" +
        "            }" +
        "            return p;" +
        "          };" +
        "        }" +
        "        var frames = win.document.querySelectorAll('iframe, frame');" +
        "        for (var i = 0; i < frames.length; i++) {" +
        "          try { if (frames[i].contentWindow) installOnWin(frames[i].contentWindow); } catch (eF) {}" +
        "        }" +
        "      } catch (eW) {}" +
        "    }" +
        "    installOnWin(window);" +
        "  } catch (err) {}" +
        "})();";

    private static final String EXTRACTION_JS =
        "(function() {" +
        "  try {" +
        "    var out = [];" +
        "    var fallbackParts = [];" +
        "    var rawParts = [];" +
        "    var capturedApiList = [];" +
        "    var hasZhengfangContext = false;" +
        "    var hasPasswordForm = false;" +
        "    var dayPatterns = [/星期一|周一|礼拜一|Monday|\\bMon\\b/i, /星期二|周二|礼拜二|Tuesday|\\bTue\\b/i, /星期三|周三|礼拜三|Wednesday|\\bWed\\b/i, /星期四|周四|礼拜四|Thursday|\\bThu\\b/i, /星期五|周五|礼拜五|Friday|\\bFri\\b/i, /星期六|周六|礼拜六|Saturday|\\bSat\\b/i, /星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|\\bSun\\b/i];" +
        "    function safeStr(v) { return typeof v === 'string' ? v : String(v || ''); }" +
        "    function scanDoc(doc) {" +
        "      try {" +
        "        var href = safeStr(doc.location && doc.location.href);" +
        "        if (/xskbcx/i.test(href) || doc.querySelector('#kbgrid_table_0, #kblist_table, #xnm')) { hasZhengfangContext = true; }" +
        "        var win = doc.defaultView;" +
        "        if (win && Array.isArray(win.__campusCapturedPayloads)) {" +
        "          for (var c = 0; c < win.__campusCapturedPayloads.length; c++) {" +
        "            if (win.__campusCapturedPayloads[c]) capturedApiList.push(win.__campusCapturedPayloads[c]);" +
        "          }" +
        "        }" +
        "      } catch (eWin) {}" +
        "      var tbls = Array.from(doc.querySelectorAll('table'));" +
        "      var foundInDoc = 0;" +
        "      for (var i = 0; i < tbls.length; i++) {" +
        "        var t = tbls[i];" +
        "        var nestedTbls = Array.from(t.querySelectorAll('table'));" +
        "        var hasNestedKb = nestedTbls.some(function(nt) { return Boolean(nt.querySelector('.timetable_con, .kbcontent, .kbcontent1, .class_div')) || /kbgrid|kblist|kbtable|coursetable/i.test(safeStr(nt.id)); });" +
        "        if (hasNestedKb) { continue; }" +
        "        var txt = safeStr(t.textContent).trim();" +
        "        var id = safeStr(t.id).toLowerCase();" +
        "        var cls = (typeof t.className === 'string' ? t.className : '').toLowerCase();" +
        "        var hasKb = Boolean(t.querySelector('.kbcontent, .kbcontent1, .timetable_con, .course-item, .kb_item, .class_div'));" +
        "        var hits = dayPatterns.filter(function(re){ return re.test(txt); }).length;" +
        "        var isListOrFlat = (/课表信息|课程信息|课程名称|课程名|上课时间|早读|晚读|时间段/.test(txt) && /周数|周次|上课地点|教师|星期|周几|节次/.test(txt));" +
        "        if (hasKb || id.indexOf('kbtable') >= 0 || id.indexOf('kbgrid') >= 0 || id.indexOf('kblist') >= 0 || id.indexOf('ylkbtable') >= 0 || id.indexOf('coursetable') >= 0 || cls.indexOf('timetable') >= 0 || hits >= 2 || isListOrFlat || (/考试时间|考试日期|考试安排/.test(txt) && /考试科目|课程名称|考场|座位/.test(txt))) {" +
        "          out.push(t.outerHTML);" +
        "          foundInDoc++;" +
        "        }" +
        "      }" +
        "      if (doc.querySelector('input[type=\"password\"]')) { hasPasswordForm = true; }" +
        "      if ((doc.body || doc.documentElement) && out.length === 0) {" +
        "        try {" +
        "          var eamsScripts = Array.from(doc.querySelectorAll('script')).map(function(s){ return s.textContent || ''; }).filter(function(t){ return t.indexOf('TaskActivity(') >= 0; }).join('\\n');" +
        "          if (eamsScripts) {" +
        "            fallbackParts.push(('<script>' + eamsScripts + '</script>').slice(0, 300000));" +
        "          } else if (foundInDoc === 0 && !doc.querySelector('input[type=\"password\"]')) {" +
        "            var clone = (doc.body || doc.documentElement).cloneNode(true);" +
        "            var rm = clone.querySelectorAll('script, style, noscript, svg');" +
        "            for (var r = 0; r < rm.length; r++) rm[r].remove();" +
        "            fallbackParts.push((clone.innerHTML || clone.outerHTML || '').slice(0, 300000));" +
        "            rawParts.push((clone.textContent || '').slice(0, 60000));" +
        "          }" +
        "        } catch (e2) {}" +
        "      }" +
        "      var frames = Array.from(doc.querySelectorAll('iframe, frame'));" +
        "      for (var j = 0; j < frames.length; j++) {" +
        "        try {" +
        "          if (frames[j].contentDocument) scanDoc(frames[j].contentDocument);" +
        "        } catch (e) {}" +
        "      }" +
        "    }" +
        "    scanDoc(document);" +
        "    var capturedApiJson = capturedApiList.length > 0 ? capturedApiList[capturedApiList.length - 1] : '';" +
        "    var fallbackStr = capturedApiJson ? capturedApiJson.slice(0, 600000) : (out.length === 0 ? fallbackParts.join('\\n') : '');" +
        "    var rawStr = out.length === 0 ? rawParts.join('\\n') : '';" +
        "    return JSON.stringify({ pageUrl: window.location.href, title: document.title || '', tablesHtml: out, fallbackHtml: fallbackStr, rawText: rawStr, capturedApiJson: capturedApiJson, hasZhengfangContext: hasZhengfangContext, isLoginPage: out.length === 0 && !fallbackStr && hasPasswordForm });" +
        "  } catch (err) {" +
        "    return JSON.stringify({ pageUrl: window.location.href, title: document.title || '', tablesHtml: [], fallbackHtml: '', rawText: '', capturedApiJson: '', hasZhengfangContext: false, error: String(err) });" +
        "  }" +
        "})();";

    private static final String DIAGNOSTIC_JS =
        "(function() {" +
        "  try {" +
        "    function safeStr(v) { return typeof v === 'string' ? v : String(v || ''); }" +
        "    function maskText(input) {" +
        "      if (!input) return input;" +
        "      return input" +
        "        .replace(/\\b\\d{8,14}\\b/g, '[ID_MASKED]')" +
        "        .replace(/(学号|姓名|身份证|手机|电话)[：: ]*[^\\s<|\"']+/g, '$1:[MASKED]');" +
        "    }" +
        "    function sanitizeApiPayload(rawJson) {" +
        "      try {" +
        "        var parsed = JSON.parse(rawJson);" +
        "        if (parsed && parsed.xsxx && typeof parsed.xsxx === 'object') {" +
        "          for (var key in parsed.xsxx) {" +
        "            if (Object.prototype.hasOwnProperty.call(parsed.xsxx, key)) {" +
        "              var lk = key.toLowerCase();" +
        "              if (lk === 'xh' || lk === 'xm' || lk.indexOf('xm') >= 0 || lk.indexOf('xh') >= 0 || lk.indexOf('dh') >= 0 || lk.indexOf('sj') >= 0 || lk.indexOf('sfzh') >= 0 || lk.indexOf('bj') >= 0) {" +
        "                parsed.xsxx[key] = lk.indexOf('xh') >= 0 ? '[ID_MASKED]' : '[MASKED]';" +
        "              }" +
        "            }" +
        "          }" +
        "        }" +
        "        return maskText(JSON.stringify(parsed));" +
        "      } catch (eApi) { return maskText(rawJson); }" +
        "    }" +
        "    function stripNoise(el) {" +
        "      var clone = el.cloneNode(true);" +
        "      var rm = clone.querySelectorAll('script, style, noscript, svg');" +
        "      for (var r = 0; r < rm.length; r++) rm[r].remove();" +
        "      return clone;" +
        "    }" +
        "    var dayPatterns = [/星期一|周一|礼拜一|Monday|\\bMon\\b/i, /星期二|周二|礼拜二|Tuesday|\\bTue\\b/i, /星期三|周三|礼拜三|Wednesday|\\bWed\\b/i, /星期四|周四|礼拜四|Thursday|\\bThu\\b/i, /星期五|周五|礼拜五|Friday|\\bFri\\b/i, /星期六|周六|礼拜六|Saturday|\\bSat\\b/i, /星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|\\bSun\\b/i];" +
        "    var framesCount = 0;" +
        "    var candidates = [];" +
        "    var eamsScriptParts = [];" +
        "    var bodyFallbacks = [];" +
        "    var capturedApiList = [];" +
        "    function scoreTable(t) {" +
        "      var txt = safeStr(t.textContent).trim();" +
        "      var id = safeStr(t.id).toLowerCase();" +
        "      var cls = (typeof t.className === 'string' ? t.className : '').toLowerCase();" +
        "      var score = 0;" +
        "      if (t.querySelector('.kbcontent, .kbcontent1, .timetable_con, .course-item, .kb_item, .class_div')) score += 100;" +
        "      if (/kbtable|kbgrid|kblist|ylkbtable|coursetable|timetable/.test(id) || /timetable/.test(cls)) score += 80;" +
        "      var hits = dayPatterns.filter(function(re){ return re.test(txt); }).length;" +
        "      if (hits >= 2) score += 50 + hits * 5;" +
        "      if (/课表信息|课程信息|课程名称|课程名|上课时间|早读|晚读|时间段/.test(txt) && /周数|周次|上课地点|教师|星期|周几|节次/.test(txt)) score += 45;" +
        "      if (t.querySelector('table')) score -= 60;" +
        "      score += Math.min(30, txt.length / 200);" +
        "      return score;" +
        "    }" +
        "    function scanDoc(doc) {" +
        "      framesCount++;" +
        "      try {" +
        "        var win = doc.defaultView;" +
        "        if (win && Array.isArray(win.__campusCapturedPayloads)) {" +
        "          for (var c = 0; c < win.__campusCapturedPayloads.length; c++) {" +
        "            if (win.__campusCapturedPayloads[c]) capturedApiList.push(win.__campusCapturedPayloads[c]);" +
        "          }" +
        "        }" +
        "      } catch (eWin) {}" +
        "      var tbls = Array.from(doc.querySelectorAll('table'));" +
        "      for (var i = 0; i < tbls.length; i++) {" +
        "        var t = tbls[i];" +
        "        if (safeStr(t.textContent).length > 30) {" +
        "          candidates.push({ table: t, score: scoreTable(t) });" +
        "        }" +
        "      }" +
        "      try {" +
        "        var scripts = Array.from(doc.querySelectorAll('script'))" +
        "          .map(function(s){ return s.textContent || ''; })" +
        "          .filter(function(txt){ return txt.indexOf('TaskActivity(') >= 0; });" +
        "        for (var k = 0; k < scripts.length; k++) eamsScriptParts.push(scripts[k]);" +
        "      } catch (eScript) {}" +
        "      if (doc.body) {" +
        "        try {" +
        "          var cleanedBody = stripNoise(doc.body);" +
        "          var html = safeStr(cleanedBody.innerHTML).trim();" +
        "          var txtB = safeStr(cleanedBody.textContent).trim();" +
        "          if (html) {" +
        "            var bScore = Math.min(20, txtB.length / 200);" +
        "            if (cleanedBody.querySelector('.timetable_con, .kbcontent, .class_div, #kbgrid_table_0, #kblist_table, #courseTable')) bScore += 100;" +
        "            var bHits = dayPatterns.filter(function(re){ return re.test(txtB); }).length;" +
        "            if (bHits >= 2) bScore += 50 + bHits * 5;" +
        "            bodyFallbacks.push({ html: '<div data-snapshot-fallback=\"body\">' + html.slice(0, 120000) + '</div>', score: bScore });" +
        "          }" +
        "        } catch (eBody) {}" +
        "      }" +
        "      var frames = Array.from(doc.querySelectorAll('iframe, frame'));" +
        "      for (var j = 0; j < frames.length; j++) {" +
        "        try {" +
        "          if (frames[j].contentDocument) scanDoc(frames[j].contentDocument);" +
        "        } catch (eFrame) {}" +
        "      }" +
        "    }" +
        "    scanDoc(document);" +
        "    candidates.sort(function(a, b){ return b.score - a.score; });" +
        "    var sanitizedTablesHtml = [];" +
        "    var totalChars = 0;" +
        "    for (var m = 0; m < Math.min(candidates.length, 5); m++) {" +
        "      var masked = maskText(stripNoise(candidates[m].table).outerHTML || '');" +
        "      if (sanitizedTablesHtml.length > 0 && totalChars + masked.length > 240000) continue;" +
        "      sanitizedTablesHtml.push(masked);" +
        "      totalChars += masked.length;" +
        "    }" +
        "    if (sanitizedTablesHtml.length === 0 && eamsScriptParts.length > 0) {" +
        "      var maskedScripts = maskText(eamsScriptParts.join('\\n')).slice(0, 240000);" +
        "      sanitizedTablesHtml.push('<script>' + maskedScripts + '</script>');" +
        "    }" +
        "    if (sanitizedTablesHtml.length === 0 && bodyFallbacks.length > 0) {" +
        "      bodyFallbacks.sort(function(a, b){ return b.score - a.score; });" +
        "      sanitizedTablesHtml.push(maskText(bodyFallbacks[0].html));" +
        "    }" +
        "    var sanitizedApiJson = capturedApiList.length > 0 ? sanitizeApiPayload(capturedApiList[capturedApiList.length - 1]).slice(0, 240000) : '';" +
        "    return JSON.stringify({ pageUrl: window.location.href, title: document.title || '', framesCount: framesCount, sanitizedTablesHtml: sanitizedTablesHtml, sanitizedApiJson: sanitizedApiJson });" +
        "  } catch (err) {" +
        "    return JSON.stringify({ pageUrl: window.location.href, title: document.title || '', framesCount: 0, sanitizedTablesHtml: [], sanitizedApiJson: '', error: String(err) });" +
        "  }" +
        "})();";

    private static final String EXPORT_HTML_JS =
        "(function() {" +
        "  try {" +
        "    function safeStr(v) { return typeof v === 'string' ? v : String(v || ''); }" +
        "    var dayPatterns = [/星期一|周一|礼拜一|Monday|\\bMon\\b/i, /星期二|周二|礼拜二|Tuesday|\\bTue\\b/i, /星期三|周三|礼拜三|Wednesday|\\bWed\\b/i, /星期四|周四|礼拜四|Thursday|\\bThu\\b/i, /星期五|周五|礼拜五|Friday|\\bFri\\b/i, /星期六|周六|礼拜六|Saturday|\\bSat\\b/i, /星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|\\bSun\\b/i];" +
        "    var docScores = [];" +
        "    var capturedApiList = [];" +
        "    function collectDocs(doc) {" +
        "      try {" +
        "        var win = doc.defaultView;" +
        "        if (win && Array.isArray(win.__campusCapturedPayloads)) {" +
        "          for (var c = 0; c < win.__campusCapturedPayloads.length; c++) {" +
        "            if (win.__campusCapturedPayloads[c]) capturedApiList.push(win.__campusCapturedPayloads[c]);" +
        "          }" +
        "        }" +
        "      } catch (eWin) {}" +
        "      var txt = doc.body ? safeStr(doc.body.textContent).trim() : '';" +
        "      var score = Math.min(20, txt.length / 300);" +
        "      if (doc.querySelector('.timetable_con, .kbcontent, .kbcontent1, .class_div, #kbgrid_table_0, #kblist_table, #courseTable, #kbtable')) score += 120;" +
        "      var hits = dayPatterns.filter(function(re){ return re.test(txt); }).length;" +
        "      if (hits >= 2) score += 40 + hits * 6;" +
        "      docScores.push({ doc: doc, score: score });" +
        "      var frames = Array.from(doc.querySelectorAll('iframe, frame'));" +
        "      for (var i = 0; i < frames.length; i++) {" +
        "        try { if (frames[i].contentDocument) collectDocs(frames[i].contentDocument); } catch (eF) {}" +
        "      }" +
        "    }" +
        "    collectDocs(document);" +
        "    docScores.sort(function(a, b){ return b.score - a.score; });" +
        "    var primaryDoc = docScores.length > 0 ? docScores[0].doc : document;" +
        "    var rootEl = primaryDoc.documentElement || document.documentElement;" +
        "    var clone = rootEl.cloneNode(true);" +
        "    var head = clone.querySelector('head');" +
        "    if (head && !head.querySelector('meta[charset], meta[http-equiv=\"Content-Type\"]')) {" +
        "      var meta = primaryDoc.createElement('meta');" +
        "      meta.setAttribute('charset', 'UTF-8');" +
        "      head.insertBefore(meta, head.firstChild);" +
        "    }" +
        "    var extraParts = [];" +
        "    for (var k = 1; k < docScores.length; k++) {" +
        "      var subDoc = docScores[k].doc;" +
        "      var kbTbls = Array.from(subDoc.querySelectorAll('table')).filter(function(t) {" +
        "        var hasNestedKb = Array.from(t.querySelectorAll('table')).some(function(nt) { return Boolean(nt.querySelector('.timetable_con, .kbcontent, .class_div')) || /kbgrid|kblist|kbtable|coursetable/i.test(safeStr(nt.id)); });" +
        "        if (hasNestedKb) return false;" +
        "        return Boolean(t.querySelector('.timetable_con, .kbcontent, .class_div')) || /kbgrid|kblist|kbtable|coursetable/i.test(safeStr(t.id));" +
        "      });" +
        "      for (var m = 0; m < kbTbls.length; m++) extraParts.push(kbTbls[m].outerHTML);" +
        "    }" +
        "    var htmlOut = '<!doctype html>\\n' + clone.outerHTML;" +
        "    if (extraParts.length > 0) {" +
        "      var extraBlock = '<div data-campusflow-iframe-tables=\"true\" style=\"display:none\">' + extraParts.join('\\n') + '</div>';" +
        "      htmlOut = /<\\/body>/i.test(htmlOut) ? htmlOut.replace(/<\\/body>/i, extraBlock + '</body>') : (htmlOut + extraBlock);" +
        "    }" +
        "    var capturedApiJson = capturedApiList.length > 0 ? capturedApiList[capturedApiList.length - 1] : '';" +
        "    return JSON.stringify({ ok: true, pageUrl: window.location.href, title: primaryDoc.title || document.title || '', html: htmlOut, capturedApiJson: capturedApiJson });" +
        "  } catch (err) {" +
        "    return JSON.stringify({ ok: false, error: String(err) });" +
        "  }" +
        "})();";

    private static final String ASYNC_ZHENGFANG_API_JS =
        "(function() {" +
        "  var reqId = '__REQ_ID__';" +
        "  function reply(val) {" +
        "    try {" +
        "      if (window.__campusBridge && window.__campusBridge.onApiResult) {" +
        "        window.__campusBridge.onApiResult(reqId, typeof val === 'string' ? val : '');" +
        "      }" +
        "    } catch (e) {}" +
        "  }" +
        "  (async function() {" +
        "    try {" +
        "      function safeStr(v) { return typeof v === 'string' ? v : String(v || ''); }" +
        "      function readFieldVal(doc, name) {" +
        "        var el = doc.getElementById(name) || doc.querySelector('select[name=\"' + name + '\"], input[name=\"' + name + '\"]');" +
        "        if (!el) return '';" +
        "        var v = safeStr(el.value).trim();" +
        "        if (!v && el.tagName && el.tagName.toLowerCase() === 'select') {" +
        "          var opt = el.querySelector('option:checked') || (el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null);" +
        "          if (opt) v = safeStr(opt.value).trim();" +
        "        }" +
        "        return v;" +
        "      }" +
        "      var docs = [];" +
        "      function walk(doc) {" +
        "        docs.push(doc);" +
        "        var frames = Array.from(doc.querySelectorAll('iframe, frame'));" +
        "        for (var i = 0; i < frames.length; i++) {" +
        "          try { if (frames[i].contentDocument) walk(frames[i].contentDocument); } catch (e) {}" +
        "        }" +
        "      }" +
        "      walk(document);" +
        "      for (var d = 0; d < docs.length; d++) {" +
        "        var win = docs[d].defaultView;" +
        "        if (win && Array.isArray(win.__campusCapturedPayloads) && win.__campusCapturedPayloads.length > 0) {" +
        "          reply(win.__campusCapturedPayloads[win.__campusCapturedPayloads.length - 1]);" +
        "          return;" +
        "        }" +
        "      }" +
        "      for (var d2 = 0; d2 < docs.length; d2++) {" +
        "        var doc = docs[d2];" +
        "        var href = safeStr((doc.location && doc.location.href) || window.location.href);" +
        "        var isZf = /xskbcx/i.test(href) || Boolean(doc.querySelector('#kbgrid_table_0, #kblist_table')) || (Boolean(readFieldVal(doc, 'xnm')) && Boolean(readFieldVal(doc, 'xqm')));" +
        "        if (!isZf || typeof fetch !== 'function') continue;" +
        "        var xnm = readFieldVal(doc, 'xnm');" +
        "        var xqm = readFieldVal(doc, 'xqm');" +
        "        if (!xnm || !xqm) continue;" +
        "        var gnmkMatch = href.match(/[?&]gnmkdm=([^&]+)/i);" +
        "        var gnmkdm = gnmkMatch ? gnmkMatch[1] : 'N2151';" +
        "        var urls = [];" +
        "        try { urls.push(new URL('xskbcx_cxXsgrkb.html?gnmkdm=' + encodeURIComponent(gnmkdm), href).href); } catch (eU1) {}" +
        "        var basePrefix = href.split('/kbcx/')[0];" +
        "        if (basePrefix && /^https?:/i.test(basePrefix)) {" +
        "          var alt = basePrefix + '/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=' + encodeURIComponent(gnmkdm);" +
        "          if (urls.indexOf(alt) < 0) urls.push(alt);" +
        "        }" +
        "        for (var uIdx = 0; uIdx < urls.length; uIdx++) {" +
        "          var controller = typeof AbortController === 'function' ? new AbortController() : null;" +
        "          var tid = controller ? setTimeout(function() { controller.abort(); }, 2800) : null;" +
        "          try {" +
        "            var resp = await fetch(urls[uIdx], {" +
        "              method: 'POST'," +
        "              credentials: 'include'," +
        "              headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' }," +
        "              body: 'xnm=' + encodeURIComponent(xnm) + '&xqm=' + encodeURIComponent(xqm) + '&kzlx=ck'," +
        "              signal: controller ? controller.signal : undefined" +
        "            });" +
        "            if (resp && resp.ok) {" +
        "              var txt = await resp.text();" +
        "              var parsed = JSON.parse(txt);" +
        "              if (parsed && Array.isArray(parsed.kbList) && parsed.kbList.length > 0) {" +
        "                reply(txt);" +
        "                return;" +
        "              }" +
        "            }" +
        "          } catch (eFetch) {}" +
        "          finally { if (tid) clearTimeout(tid); }" +
        "        }" +
        "      }" +
        "      reply('');" +
        "    } catch (e) { reply(''); }" +
        "  })();" +
        "})();";

    private WebView webView;
    private EditText urlInput;
    private ProgressBar progressBar;
    private Button backBtn;
    private Button uaToggleBtn;
    private LinearLayout errorBanner;
    private TextView errorTextView;
    private Button flipSchemeBtn;

    private String mobileUa = "";
    private static final String EXAM_EXTRACTION_JS =
        "(() => {" +
        "  try {" +
        "    const out = [];" +
        "    const fallbackParts = [];" +
        "    const rawParts = [];" +
        "    let hasPasswordForm = false;" +
        "    const hasVisiblePassword = (doc) => Array.from(doc.querySelectorAll('input[type=\"password\"]')).some((el) => {" +
        "      try {" +
        "        const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;" +
        "        return Boolean(r && r.width > 0 && r.height > 0);" +
        "      } catch (e) { return true; }" +
        "    });" +
        "    const scanDoc = (doc) => {" +
        "      try {" +
        "        const body = doc.body || doc.documentElement;" +
        "        if (body) {" +
        "          const visiblePwd = hasVisiblePassword(doc);" +
        "          if (visiblePwd) hasPasswordForm = true;" +
        "          const clone = body.cloneNode(true);" +
        "          clone.querySelectorAll('script, style, noscript, svg, input, textarea, select').forEach(el => el.remove());" +
        "          const tables = Array.from(clone.querySelectorAll('table, [role=table], [role=grid], .el-table'));" +
        "          for (const t of tables) {" +
        "            const txt = String(t.textContent || '');" +
        "            if (/考试|考场|座位/.test(txt)) out.push(t.outerHTML);" +
        "          }" +
        "          if (!visiblePwd) {" +
        "            const html = String(clone.innerHTML || '').trim();" +
        "            const txt = String((body.innerText || clone.textContent) || '').trim();" +
        "            if (html) fallbackParts.push(html.slice(0, 300000));" +
        "            if (txt) rawParts.push(txt.slice(0, 60000));" +
        "          }" +
        "        }" +
        "      } catch (eDoc) {}" +
        "      try {" +
        "        const frames = Array.from(doc.querySelectorAll('iframe, frame'));" +
        "        for (const frame of frames) {" +
        "          try {" +
        "            if (frame.contentDocument) scanDoc(frame.contentDocument);" +
        "          } catch (eFrame) {}" +
        "        }" +
        "      } catch (eFrames) {}" +
        "    };" +
        "    scanDoc(document);" +
        "    const fallbackHtml = fallbackParts.join('\\n').slice(0, 300000);" +
        "    const rawText = rawParts.join('\\n').slice(0, 60000);" +
        "    return JSON.stringify({" +
        "      pageUrl: location.href," +
        "      title: document.title || ''," +
        "      tablesHtml: out," +
        "      fallbackHtml: fallbackHtml," +
        "      rawText: rawText," +
        "      isLoginPage: out.length === 0 && !fallbackHtml && hasPasswordForm" +
        "    });" +
        "  } catch (err) {" +
        "    return JSON.stringify({ pageUrl: location.href, title: document.title || '', tablesHtml: [], fallbackHtml: '', rawText: '', error: String(err) });" +
        "  }" +
        "})();";

    private boolean isExamMode() { return getIntent().getBooleanExtra("examMode", false); }

    private boolean isDesktopMode = false;
    private boolean hasMainFrameError = false;
    private String currentTargetUrl = DEFAULT_JWXS_URL;
    private String lastAutoFilledUrl = "";
    private Button accountBtn;
    private final Set<String> trustedSslHosts = new HashSet<>();
    private final Map<String, List<SslErrorHandler>> pendingSslHandlers = new HashMap<>();
    private final Set<String> visitedOrigins = new LinkedHashSet<>();
    private final ConcurrentHashMap<String, StringCallback> pendingApiCallbacks = new ConcurrentHashMap<>();
    private final AtomicInteger apiReqSeq = new AtomicInteger(1);
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private ActivityResultLauncher<Intent> importCookiesFileLauncher;

    private interface StringCallback {
        void onResult(String value);
    }

    private class CampusJsBridge {
        @JavascriptInterface
        public void onApiResult(String reqId, String jsonPayload) {
            if (TextUtils.isEmpty(reqId)) return;
            StringCallback cb = pendingApiCallbacks.remove(reqId);
            if (cb != null) {
                String safePayload = jsonPayload != null ? jsonPayload : "";
                mainHandler.post(() -> cb.onResult(safePayload));
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        importCookiesFileLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (
                    result.getResultCode() != RESULT_OK ||
                    result.getData() == null ||
                    result.getData().getData() == null
                ) {
                    return;
                }
                Uri uri = result.getData().getData();
                try (InputStream is = getContentResolver().openInputStream(uri)) {
                    if (is == null) {
                        Toast.makeText(this, "无法读取所选 Cookie 文件", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        bos.write(buf, 0, n);
                    }
                    applyImportedCookies(new String(bos.toByteArray(), StandardCharsets.UTF_8));
                } catch (Exception e) {
                    Toast.makeText(
                        this,
                        "读取 Cookie 文件失败：" + e.getMessage(),
                        Toast.LENGTH_SHORT
                    ).show();
                }
            }
        );

        String rawUrl = getIntent().getStringExtra(EXTRA_URL);
        currentTargetUrl = normalizeUrlInput(rawUrl);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#F2F6FF"));

        // Header container (two compact rows)
        LinearLayout headerContainer = new LinearLayout(this);
        headerContainer.setOrientation(LinearLayout.VERTICAL);
        headerContainer.setBackgroundColor(Color.parseColor("#FFFFFF"));
        headerContainer.setElevation(dp(4));
        headerContainer.setPadding(dp(10), dp(8), dp(10), dp(8));

        // Row 1: Action controls
        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        actionRow.setGravity(Gravity.CENTER_VERTICAL);

        Button closeBtn = buildButton("关闭", "#E2E8F0", "#1E293B");
        closeBtn.setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });

        backBtn = buildButton("后退", "#EEF2F7", "#334155");
        backBtn.setOnClickListener(v -> {
            if (webView != null && webView.canGoBack()) {
                hideErrorBanner();
                webView.goBack();
            } else {
                Toast.makeText(this, "已经是第一页了", Toast.LENGTH_SHORT).show();
            }
        });

        Button reloadBtn = buildButton("刷新", "#EEF2F7", "#334155");
        reloadBtn.setOnClickListener(v -> {
            if (webView != null) {
                hideErrorBanner();
                String current = webView.getUrl();
                if (!TextUtils.isEmpty(current) && !"about:blank".equals(current)) {
                    webView.reload();
                } else {
                    loadUrlClean(currentTargetUrl);
                }
            }
        });

        uaToggleBtn = buildButton("电脑版", "#EEF2F7", "#1E3A8A");
        uaToggleBtn.setOnClickListener(v -> toggleDesktopUserAgent());

        accountBtn = buildButton("账号", "#ECFDF5", "#047857");
        accountBtn.setOnClickListener(v -> showAccountManagerDialog());

        LinearLayout.LayoutParams gapMargin = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        gapMargin.setMargins(dp(5), 0, 0, 0);

        actionRow.addView(closeBtn);
        actionRow.addView(backBtn, gapMargin);
        actionRow.addView(reloadBtn, gapMargin);
        actionRow.addView(uaToggleBtn, gapMargin);
        actionRow.addView(accountBtn, gapMargin);
        refreshAccountButtonBadge();

        // Row 2: Editable URL address bar
        LinearLayout urlRow = new LinearLayout(this);
        urlRow.setOrientation(LinearLayout.HORIZONTAL);
        urlRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams urlRowParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        urlRowParams.setMargins(0, dp(6), 0, 0);
        urlRow.setLayoutParams(urlRowParams);

        urlInput = new EditText(this);
        urlInput.setText(currentTargetUrl);
        urlInput.setHint("输入学校教务系统网址 (支持 http / https)");
        urlInput.setSingleLine(true);
        urlInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        urlInput.setTextColor(Color.parseColor("#1E293B"));
        urlInput.setHintTextColor(Color.parseColor("#94A3B8"));
        urlInput.setInputType(
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI
        );
        urlInput.setImeOptions(EditorInfo.IME_ACTION_GO);
        urlInput.setPadding(dp(10), dp(6), dp(10), dp(6));
        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(Color.parseColor("#F1F5F9"));
        inputBg.setCornerRadius(dp(10));
        inputBg.setStroke(dp(1), Color.parseColor("#CBD5E1"));
        urlInput.setBackground(inputBg);
        LinearLayout.LayoutParams editParams = new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1f
        );
        editParams.setMargins(0, 0, dp(6), 0);
        urlInput.setLayoutParams(editParams);
        urlInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                navigateFromInput();
                return true;
            }
            return false;
        });

        Button goBtn = buildButton("前往", "#E0F2FE", "#0369A1");
        goBtn.setOnClickListener(v -> navigateFromInput());

        urlRow.addView(urlInput);
        urlRow.addView(goBtn);

        // Row 3: Import & Diagnostic Snapshot actions
        LinearLayout importActionRow = new LinearLayout(this);
        importActionRow.setOrientation(LinearLayout.HORIZONTAL);
        importActionRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams importActionRowParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        importActionRowParams.setMargins(0, dp(6), 0, 0);
        importActionRow.setLayoutParams(importActionRowParams);

        Button diagnosticBtn = buildCompactButton("脱敏快照", "#FEF3C7", "#B45309");
        diagnosticBtn.setOnClickListener(v -> captureDiagnosticSnapshot());

        Button exportHtmlBtn = buildCompactButton("导出HTML", "#E0E7FF", "#3730A3");
        LinearLayout.LayoutParams exportHtmlParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        exportHtmlParams.setMargins(dp(6), 0, 0, 0);
        exportHtmlBtn.setLayoutParams(exportHtmlParams);
        exportHtmlBtn.setOnClickListener(v -> exportCurrentPageHtml());

        Button importBtn = buildCompactButton(isExamMode() ? "识别考试" : "本地识别", "#007AFF", "#FFFFFF");
        importBtn.setOnClickListener(v -> extractSchedule(false));
        LinearLayout.LayoutParams importBtnParams = new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1f
        );
        importBtnParams.setMargins(dp(5), 0, 0, 0);
        importBtn.setLayoutParams(importBtnParams);

        Button aiImportBtn = buildCompactButton(isExamMode() ? "AI 识别考试" : "AI 识别", "#6366F1", "#FFFFFF");
        aiImportBtn.setOnClickListener(v -> extractSchedule(true));
        LinearLayout.LayoutParams aiBtnParams = new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1f
        );
        aiBtnParams.setMargins(dp(5), 0, 0, 0);
        aiImportBtn.setLayoutParams(aiBtnParams);

        importActionRow.addView(diagnosticBtn);
        importActionRow.addView(exportHtmlBtn);
        importActionRow.addView(importBtn);
        importActionRow.addView(aiImportBtn);

        headerContainer.addView(actionRow);
        headerContainer.addView(urlRow);
        headerContainer.addView(importActionRow);

        // Progress bar
        progressBar = new ProgressBar(
            this,
            null,
            android.R.attr.progressBarStyleHorizontal
        );
        progressBar.setMax(100);
        progressBar.setProgress(0);
        progressBar.setVisibility(View.GONE);
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(3)
        );
        progressBar.setLayoutParams(progressParams);

        // Connection helper banner (visible on load error)
        errorBanner = new LinearLayout(this);
        errorBanner.setOrientation(LinearLayout.VERTICAL);
        errorBanner.setBackgroundColor(Color.parseColor("#FEF3C7"));
        errorBanner.setPadding(dp(12), dp(8), dp(12), dp(8));
        errorBanner.setVisibility(View.GONE);

        errorTextView = new TextView(this);
        errorTextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        errorTextView.setTextColor(Color.parseColor("#92400E"));

        LinearLayout errorActions = new LinearLayout(this);
        errorActions.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams errActionsParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        errActionsParams.setMargins(0, dp(6), 0, 0);
        errorActions.setLayoutParams(errActionsParams);

        flipSchemeBtn = buildButton("改用 HTTP 访问", "#F59E0B", "#FFFFFF");
        flipSchemeBtn.setOnClickListener(v -> flipHttpSchemeAndReload());

        Button retryBtn = buildButton("重新加载", "#FFFFFF", "#78350F");
        retryBtn.setOnClickListener(v -> loadUrlClean(currentTargetUrl));

        Button dismissErrBtn = buildButton("收起提示", "#FDE68A", "#78350F");
        dismissErrBtn.setOnClickListener(v -> hideErrorBanner());

        errorActions.addView(flipSchemeBtn);
        errorActions.addView(retryBtn, gapMargin);
        errorActions.addView(dismissErrBtn, gapMargin);

        errorBanner.addView(errorTextView);
        errorBanner.addView(errorActions);

        // WebView
        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        webView.addJavascriptInterface(new CampusJsBridge(), "__campusBridge");
        LinearLayout.LayoutParams webParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        );
        webView.setLayoutParams(webParams);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setBlockNetworkImage(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            webView.setForceDarkAllowed(false);
            @SuppressWarnings("deprecation")
            int forceDarkOff = WebSettings.FORCE_DARK_OFF;
            settings.setForceDark(forceDarkOff);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            settings.setAlgorithmicDarkeningAllowed(false);
        }

        String defaultUa = settings.getUserAgentString();
        mobileUa = defaultUa
            .replace("; wv)", ")")
            .replace("; wv;", ";")
            .replace(" wv ", " ");
        settings.setUserAgentString(mobileUa);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookieManager.setAcceptThirdPartyCookies(webView, true);
        }
        if (!isKeepLoginSessionEnabled()) {
            clearSessionCookiesAndStorage(false);
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(
                WebView view,
                WebResourceRequest request
            ) {
                Uri uri = request.getUrl();
                String scheme = uri != null ? uri.getScheme() : null;
                if (scheme == null) return false;
                String lower = scheme.toLowerCase(Locale.ROOT);
                return !("http".equals(lower) || "https".equals(lower));
            }

            @Override
            public void onPageStarted(
                WebView view,
                String url,
                android.graphics.Bitmap favicon
            ) {
                super.onPageStarted(view, url, favicon);
                if (!TextUtils.isEmpty(url) && !"about:blank".equals(url)) {
                    currentTargetUrl = url;
                    recordOrigin(url);
                    if (urlInput != null && !urlInput.hasFocus()) {
                        urlInput.setText(url);
                    }
                }
                view.evaluateJavascript(AJAX_SNIFFER_JS, null);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!TextUtils.isEmpty(url) && !"about:blank".equals(url)) {
                    currentTargetUrl = url;
                    recordOrigin(url);
                    if (urlInput != null && !urlInput.hasFocus()) {
                        urlInput.setText(url);
                    }
                }
                if (!hasMainFrameError) {
                    hideErrorBanner();
                }
                if (backBtn != null) {
                    backBtn.setAlpha(webView.canGoBack() ? 1.0f : 0.55f);
                }
                if (isKeepLoginSessionEnabled()) {
                    CookieManager.getInstance().flush();
                }
                view.evaluateJavascript(AJAX_SNIFFER_JS, null);
                tryAutoFillForUrl(url);
            }

            @RequiresApi(api = Build.VERSION_CODES.M)
            @Override
            public void onReceivedError(
                WebView view,
                WebResourceRequest request,
                WebResourceError error
            ) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    CharSequence desc = error != null ? error.getDescription() : "";
                    String url = request.getUrl() != null
                        ? request.getUrl().toString()
                        : currentTargetUrl;
                    showLoadErrorBanner(
                        url,
                        desc != null ? desc.toString() : "CONNECTION_ERROR"
                    );
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(
                WebView view,
                int errorCode,
                String description,
                String failingUrl
            ) {
                super.onReceivedError(view, errorCode, description, failingUrl);
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    showLoadErrorBanner(
                        failingUrl != null ? failingUrl : currentTargetUrl,
                        description != null ? description : String.valueOf(errorCode)
                    );
                }
            }

            @Override
            public void onReceivedSslError(
                WebView view,
                SslErrorHandler handler,
                SslError error
            ) {
                String host = "";
                try {
                    if (error != null && error.getUrl() != null) {
                        Uri parsed = Uri.parse(error.getUrl());
                        if (parsed.getHost() != null) host = parsed.getHost();
                    }
                } catch (Exception ignored) {}

                if (!TextUtils.isEmpty(host) && trustedSslHosts.contains(host)) {
                    handler.proceed();
                    return;
                }

                if (isFinishing() || isDestroyed()) {
                    handler.cancel();
                    return;
                }

                final String hostKey = !TextUtils.isEmpty(host) ? host : "__default_host__";
                List<SslErrorHandler> queue = pendingSslHandlers.get(hostKey);
                if (queue != null) {
                    queue.add(handler);
                    return;
                }
                List<SslErrorHandler> newQueue = new ArrayList<>();
                newQueue.add(handler);
                pendingSslHandlers.put(hostKey, newQueue);

                final String finalHost = host;
                new AlertDialog.Builder(JwxsWebViewActivity.this)
                    .setTitle("校园网证书校验提示")
                    .setMessage(
                        "网站" +
                        (TextUtils.isEmpty(finalHost) ? "" : "（" + finalHost + "）") +
                        "的 HTTPS 证书未受系统完全信任（部分高校自签证书会出现此提示）。是否继续访问？"
                    )
                    .setCancelable(false)
                    .setPositiveButton("继续访问", (dialog, which) -> {
                        if (!TextUtils.isEmpty(finalHost)) {
                            trustedSslHosts.add(finalHost);
                        }
                        List<SslErrorHandler> queued = pendingSslHandlers.remove(hostKey);
                        if (queued != null) {
                            for (SslErrorHandler h : queued) {
                                try {
                                    h.proceed();
                                } catch (Exception ignored) {}
                            }
                        }
                    })
                    .setNegativeButton("取消", (dialog, which) -> {
                        List<SslErrorHandler> queued = pendingSslHandlers.remove(hostKey);
                        if (queued != null) {
                            for (SslErrorHandler h : queued) {
                                try {
                                    h.cancel();
                                } catch (Exception ignored) {}
                            }
                        }
                    })
                    .show();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                super.onProgressChanged(view, newProgress);
                if (progressBar == null) return;
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    if (progressBar.getVisibility() != View.VISIBLE) {
                        progressBar.setVisibility(View.VISIBLE);
                    }
                    progressBar.setProgress(newProgress);
                }
            }

            @Override
            public boolean onJsAlert(
                WebView view,
                String url,
                String message,
                JsResult result
            ) {
                if (isFinishing() || isDestroyed()) {
                    result.cancel();
                    return true;
                }
                new AlertDialog.Builder(JwxsWebViewActivity.this)
                    .setTitle("网页提示")
                    .setMessage(message != null ? message : "")
                    .setPositiveButton("确定", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(
                WebView view,
                String url,
                String message,
                JsResult result
            ) {
                if (isFinishing() || isDestroyed()) {
                    result.cancel();
                    return true;
                }
                new AlertDialog.Builder(JwxsWebViewActivity.this)
                    .setTitle("网页确认")
                    .setMessage(message != null ? message : "")
                    .setPositiveButton("确定", (d, w) -> result.confirm())
                    .setNegativeButton("取消", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
                return true;
            }

            @Override
            public boolean onCreateWindow(
                WebView view,
                boolean isDialog,
                boolean isUserGesture,
                Message resultMsg
            ) {
                final boolean[] handled = new boolean[] { false };
                WebView tempWebView = new WebView(JwxsWebViewActivity.this);
                tempWebView.setWebViewClient(new WebViewClient() {
                    private void redirectMain(WebView v, String targetUrl) {
                        if (handled[0] || TextUtils.isEmpty(targetUrl)) return;
                        String lower = targetUrl.toLowerCase(Locale.ROOT);
                        if (lower.startsWith("http://") || lower.startsWith("https://")) {
                            handled[0] = true;
                            try {
                                v.stopLoading();
                                v.destroy();
                            } catch (Exception ignored) {}
                            loadUrlClean(targetUrl);
                        }
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(
                        WebView v,
                        WebResourceRequest request
                    ) {
                        String u = request != null && request.getUrl() != null
                            ? request.getUrl().toString()
                            : "";
                        redirectMain(v, u);
                        return true;
                    }

                    @SuppressWarnings("deprecation")
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, String url) {
                        redirectMain(v, url);
                        return true;
                    }

                    @Override
                    public void onPageStarted(
                        WebView v,
                        String url,
                        android.graphics.Bitmap favicon
                    ) {
                        redirectMain(v, url);
                    }
                });
                WebView.WebViewTransport transport =
                    (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(tempWebView);
                resultMsg.sendToTarget();
                return true;
            }
        });

        root.addView(headerContainer);
        root.addView(progressBar);
        root.addView(errorBanner);
        root.addView(webView);
        setContentView(root);

        // Apply system window insets so toolbar never overlaps status bar / navigation bar
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        loadUrlClean(currentTargetUrl);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.canGoBack()) {
                    hideErrorBanner();
                    webView.goBack();
                } else {
                    setResult(RESULT_CANCELED);
                    finish();
                }
            }
        });
    }

    private String normalizeUrlInput(String raw) {
        if (raw == null) return DEFAULT_JWXS_URL;
        String trimmed = raw.trim();
        if (TextUtils.isEmpty(trimmed)) return DEFAULT_JWXS_URL;
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (lower.startsWith("http://") || lower.startsWith("https://")) {
            return trimmed;
        }
        return "https://" + trimmed;
    }

    private void navigateFromInput() {
        if (urlInput == null) return;
        String target = normalizeUrlInput(urlInput.getText().toString());
        urlInput.setText(target);
        urlInput.clearFocus();
        hideKeyboard();
        loadUrlClean(target);
    }

    private void hideKeyboard() {
        View focus = getCurrentFocus();
        if (focus != null) {
            InputMethodManager imm =
                (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.hideSoftInputFromWindow(focus.getWindowToken(), 0);
            }
        }
    }

    private void loadUrlClean(String url) {
        hasMainFrameError = false;
        hideErrorBanner();
        currentTargetUrl = normalizeUrlInput(url);
        if (urlInput != null && !urlInput.hasFocus()) {
            urlInput.setText(currentTargetUrl);
        }
        if (webView != null) {
            webView.loadUrl(currentTargetUrl);
        }
    }

    private void toggleDesktopUserAgent() {
        if (webView == null) return;
        isDesktopMode = !isDesktopMode;
        webView.getSettings().setUserAgentString(
            isDesktopMode ? DESKTOP_CHROME_UA : mobileUa
        );
        if (uaToggleBtn != null) {
            uaToggleBtn.setText(isDesktopMode ? "手机版" : "电脑版");
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(
                Color.parseColor(isDesktopMode ? "#DBEAFE" : "#EEF2F7")
            );
            bg.setCornerRadius(dp(10));
            uaToggleBtn.setBackground(bg);
        }
        hideErrorBanner();
        hasMainFrameError = false;
        webView.reload();
        Toast.makeText(
            this,
            isDesktopMode
                ? "已切换为电脑版浏览器标识并刷新"
                : "已切换为手机版浏览器标识并刷新",
            Toast.LENGTH_SHORT
        ).show();
    }

    private void showLoadErrorBanner(String failingUrl, String errorDesc) {
        hasMainFrameError = true;
        if (errorBanner == null || errorTextView == null) return;
        String cleanDesc = errorDesc != null ? errorDesc : "";
        boolean isResetOrTimeout =
            cleanDesc.contains("CONNECTION_RESET") ||
            cleanDesc.contains("TIMED_OUT") ||
            cleanDesc.contains("CONNECTION_CLOSED") ||
            cleanDesc.contains("CONNECTION_REFUSED");

        String hint;
        if (isResetOrTimeout) {
            hint =
                "连接重置或超时（" + cleanDesc + "）：若手机当前开启了 VPN/代理，高校教务网（如 .edu.cn）常会拦截或重置代理连接。请关闭 VPN 或把教务域名加入直连后点「重新加载」，也可尝试切换 HTTP/HTTPS 或电脑版标识。";
        } else {
            hint =
                "页面加载受阻（" + cleanDesc + "）：可点击下方切换 HTTP/HTTPS 重试，或检查校园网/VPN 连接后刷新。";
        }
        errorTextView.setText(hint);

        if (flipSchemeBtn != null) {
            String baseUrl = !TextUtils.isEmpty(failingUrl) ? failingUrl : currentTargetUrl;
            boolean isHttps = baseUrl.toLowerCase(Locale.ROOT).startsWith("https://");
            flipSchemeBtn.setText(isHttps ? "改用 HTTP 重试" : "改用 HTTPS 重试");
        }
        errorBanner.setVisibility(View.VISIBLE);
    }

    private void hideErrorBanner() {
        if (errorBanner != null && errorBanner.getVisibility() != View.GONE) {
            errorBanner.setVisibility(View.GONE);
        }
    }

    private void flipHttpSchemeAndReload() {
        String base = currentTargetUrl;
        if (base.toLowerCase(Locale.ROOT).startsWith("https://")) {
            base = "http://" + base.substring(8);
        } else if (base.toLowerCase(Locale.ROOT).startsWith("http://")) {
            base = "https://" + base.substring(7);
        } else {
            base = "http://" + base;
        }
        loadUrlClean(base);
    }

    private String saveTextToPublicDownloads(String fileName, byte[] payload) {
        String lower = fileName != null ? fileName.toLowerCase(Locale.ROOT) : "";
        String mime = lower.endsWith(".html") || lower.endsWith(".htm")
            ? "text/html"
            : lower.endsWith(".json")
                ? "application/json"
                : "text/plain";
        return saveTextToPublicDownloads(fileName, payload, mime);
    }

    private String saveTextToPublicDownloads(String fileName, byte[] payload, String mimeType) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, TextUtils.isEmpty(mimeType) ? "application/octet-stream" : mimeType);
                values.put(
                    MediaStore.MediaColumns.RELATIVE_PATH,
                    Environment.DIRECTORY_DOWNLOADS + File.separator + "小祥工作表"
                );
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri insertedUri = resolver.insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values
                );
                if (insertedUri != null) {
                    try (OutputStream os = resolver.openOutputStream(insertedUri, "wt")) {
                        if (os != null) {
                            os.write(payload);
                            os.flush();
                        } else {
                            throw new IllegalStateException("Empty MediaStore stream");
                        }
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(insertedUri, done, null, null);
                    return "Download/小祥工作表/" + fileName;
                }
            } catch (Exception ignored) {}
        }
        try {
            File baseDir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (baseDir == null) baseDir = getFilesDir();
            File targetDir = new File(baseDir, "小祥工作表");
            if (!targetDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                targetDir.mkdirs();
            }
            File outFile = new File(targetDir, fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(payload);
                fos.flush();
            }
            return outFile.getAbsolutePath();
        } catch (Exception ignored) {}
        return "";
    }

    private void fetchZhengfangApiWithTimeout(StringCallback callback) {
        if (webView == null || isFinishing() || isDestroyed()) {
            callback.onResult("");
            return;
        }
        String reqId = "zf-" + apiReqSeq.getAndIncrement();
        pendingApiCallbacks.put(reqId, callback);

        Runnable timeoutTask = () -> {
            StringCallback pending = pendingApiCallbacks.remove(reqId);
            if (pending != null) {
                pending.onResult("");
            }
        };
        mainHandler.postDelayed(timeoutTask, 3500);

        String script = ASYNC_ZHENGFANG_API_JS.replace("__REQ_ID__", reqId);
        webView.evaluateJavascript(script, v -> {
            // Async response arrives via CampusJsBridge.onApiResult or timeoutTask
        });
    }

    private String sanitizeZhengfangApiJson(String rawApiJson) {
        if (TextUtils.isEmpty(rawApiJson)) return "";
        String candidate = rawApiJson;
        try {
            JSONObject obj = new JSONObject(rawApiJson);
            JSONObject xsxx = obj.optJSONObject("xsxx");
            if (xsxx != null) {
                JSONArray names = xsxx.names();
                if (names != null) {
                    for (int i = 0; i < names.length(); i++) {
                        String key = names.optString(i, "");
                        String lk = key.toLowerCase(Locale.ROOT);
                        if (
                            lk.equals("xh") ||
                            lk.equals("xm") ||
                            lk.contains("xm") ||
                            lk.contains("xh") ||
                            lk.contains("dh") ||
                            lk.contains("sj") ||
                            lk.contains("sfzh") ||
                            lk.contains("bj")
                        ) {
                            xsxx.put(key, lk.contains("xh") ? "[ID_MASKED]" : "[MASKED]");
                        }
                    }
                }
            }
            candidate = obj.toString();
        } catch (Exception ignored) {}
        return candidate
            .replaceAll("\\b\\d{8,14}\\b", "[ID_MASKED]")
            .replaceAll("(学号|姓名|身份证|手机|电话)[：: ]*[^\\s<|\"']+", "$1:[MASKED]");
    }

    private String captureWebViewScreenshotDataUrl() {
        if (webView == null) return "";
        int w = webView.getWidth();
        int h = webView.getHeight();
        if (w <= 0 || h <= 0) return "";
        Bitmap rawBitmap = null;
        Bitmap scaledBitmap = null;
        try {
            rawBitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(rawBitmap);
            canvas.drawColor(Color.WHITE);
            webView.draw(canvas);

            Bitmap target = rawBitmap;
            if (w > 1280) {
                int targetH = Math.max(1, Math.round((float) h * 1280f / (float) w));
                scaledBitmap = Bitmap.createScaledBitmap(rawBitmap, 1280, targetH, true);
                target = scaledBitmap;
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            target.compress(Bitmap.CompressFormat.JPEG, 80, bos);
            byte[] jpegBytes = bos.toByteArray();
            if (jpegBytes.length == 0) return "";
            return "data:image/jpeg;base64," + Base64.encodeToString(jpegBytes, Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return "";
        } finally {
            if (scaledBitmap != null && scaledBitmap != rawBitmap) {
                try {
                    scaledBitmap.recycle();
                } catch (Exception ignored) {}
            }
            if (rawBitmap != null) {
                try {
                    rawBitmap.recycle();
                } catch (Exception ignored) {}
            }
        }
    }

    private void extractSchedule(boolean preferAi) {
        if (webView == null) return;
        webView.evaluateJavascript(isExamMode() ? EXAM_EXTRACTION_JS : EXTRACTION_JS, value -> {
            if (value == null || "null".equals(value)) {
                Toast.makeText(this, "未读取到页面内容，请等待加载完成", Toast.LENGTH_SHORT).show();
                return;
            }
            try {
                Object parsedToken = new JSONTokener(value).nextValue();
                String jsonStr = parsedToken instanceof String ? (String) parsedToken : value;
                JSONObject obj = new JSONObject(jsonStr);
                String existingCaptured = obj.optString("capturedApiJson", "");
                boolean hasZhengfang = obj.optBoolean("hasZhengfangContext", false);
                if (!isExamMode() && TextUtils.isEmpty(existingCaptured) && (hasZhengfang || obj.optJSONArray("tablesHtml") == null || obj.optJSONArray("tablesHtml").length() == 0)) {
                    fetchZhengfangApiWithTimeout(apiJson -> {
                        if (!TextUtils.isEmpty(apiJson)) {
                            try {
                                String sliced = apiJson.length() > 600000 ? apiJson.substring(0, 600000) : apiJson;
                                obj.put("fallbackHtml", sliced);
                            } catch (Exception ignored) {}
                        }
                        finishExtractWithPayload(obj, preferAi);
                    });
                } else {
                    finishExtractWithPayload(obj, preferAi);
                }
            } catch (Exception e) {
                Toast.makeText(this, "解析课表失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void finishExtractWithPayload(JSONObject obj) {
        finishExtractWithPayload(obj, false);
    }

    private void finishExtractWithPayload(JSONObject obj, boolean preferAi) {
        if (isFinishing() || isDestroyed()) return;
        try {
            JSONArray tables = obj.optJSONArray("tablesHtml");
            String fallbackHtml = obj.optString("fallbackHtml", "");
            String rawText = obj.optString("rawText", "");
            boolean hasTables = tables != null && tables.length() > 0;
            boolean hasFallback = fallbackHtml.length() > 20 || rawText.length() > 20;
            boolean isLoginPage = obj.optBoolean("isLoginPage", false);

            String screenshotDataUrl = "";
            if (preferAi) {
                obj.put("preferAi", true);
                if (!hasTables && (isExamMode() || (fallbackHtml.length() < 200 && rawText.length() < 200))) {
                    screenshotDataUrl = captureWebViewScreenshotDataUrl();
                    if (!TextUtils.isEmpty(screenshotDataUrl)) {
                        obj.put("pageScreenshotDataUrl", screenshotDataUrl);
                    }
                }
            }

            if (!hasTables && !hasFallback && TextUtils.isEmpty(screenshotDataUrl)) {
                String msg = isExamMode()
                    ? (isLoginPage
                        ? "当前似乎仍停留在登录页，请先登录并进入【考试安排】页面"
                        : "当前页面未检测到考试信息，请先登录后进入【考试安排】页面")
                    : (isLoginPage
                        ? "当前似乎仍停留在登录页，请先登录并进入【个人课表】页面"
                        : "当前页面未检测到课表信息，请先登录后进入【个人课表】页面");
                Toast.makeText(
                    this,
                    msg,
                    Toast.LENGTH_LONG
                ).show();
                return;
            }

            Intent result = new Intent();
            result.putExtra(RESULT_TYPE, RESULT_TYPE_EXTRACT);
            File tempFile = new File(
                getCacheDir(),
                "jwxs-extract-" + System.currentTimeMillis() + ".json"
            );
            try (FileOutputStream fos = new FileOutputStream(tempFile)) {
                fos.write(obj.toString().getBytes(StandardCharsets.UTF_8));
                result.putExtra(RESULT_EXTRACT_FILE_PATH, tempFile.getAbsolutePath());
            } catch (Exception fileErr) {
                result.putExtra(RESULT_PAGE_URL, obj.optString("pageUrl", ""));
                result.putExtra(RESULT_TITLE, obj.optString("title", ""));
                result.putExtra(RESULT_TABLES_JSON, tables != null ? tables.toString() : "[]");
                result.putExtra(RESULT_FALLBACK_HTML, fallbackHtml);
                result.putExtra(RESULT_RAW_TEXT, rawText);
            }
            setResult(RESULT_OK, result);
            finish();
        } catch (Exception e) {
            Toast.makeText(this, "解析课表失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    private void captureDiagnosticSnapshot() {
        if (webView == null) return;
        webView.evaluateJavascript(DIAGNOSTIC_JS, value -> {
            if (value == null || "null".equals(value)) {
                Toast.makeText(this, "未读取到页面内容，请等待加载完成", Toast.LENGTH_SHORT).show();
                return;
            }
            try {
                Object parsedToken = new JSONTokener(value).nextValue();
                String jsonStr = parsedToken instanceof String ? (String) parsedToken : value;
                JSONObject obj = new JSONObject(jsonStr);
                String existingSanitizedApi = obj.optString("sanitizedApiJson", "");
                if (TextUtils.isEmpty(existingSanitizedApi)) {
                    fetchZhengfangApiWithTimeout(apiJson -> {
                        if (!TextUtils.isEmpty(apiJson)) {
                            try {
                                String sanitized = sanitizeZhengfangApiJson(apiJson);
                                if (sanitized.length() > 240000) {
                                    sanitized = sanitized.substring(0, 240000);
                                }
                                obj.put("sanitizedApiJson", sanitized);
                            } catch (Exception ignored) {}
                        }
                        presentDiagnosticSnapshotDialog(obj);
                    });
                } else {
                    presentDiagnosticSnapshotDialog(obj);
                }
            } catch (Exception e) {
                Toast.makeText(this, "生成脱敏快照失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void presentDiagnosticSnapshotDialog(JSONObject obj) {
        if (isFinishing() || isDestroyed()) return;
        try {
            JSONArray tables = obj.optJSONArray("sanitizedTablesHtml");
            String sanitizedApi = obj.optString("sanitizedApiJson", "");
            int tableCount = tables != null ? tables.length() : 0;
            if (tableCount == 0 && TextUtils.isEmpty(sanitizedApi)) {
                String errMsg = obj.optString("error", "");
                Toast.makeText(
                    this,
                    !errMsg.isEmpty()
                        ? "抓取脱敏快照出错：" + errMsg
                        : "当前页面暂无可抓取的 DOM 内容，请确认网页已加载完成",
                    Toast.LENGTH_LONG
                ).show();
                return;
            }

            String snapshotJson = obj.toString(2);
            byte[] payload = snapshotJson.getBytes(StandardCharsets.UTF_8);

            File shareDir = new File(getCacheDir(), "shared");
            if (!shareDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                shareDir.mkdirs();
            }
            File shareFile = new File(shareDir, "jwxs-diagnostic-snapshot.json");
            try (FileOutputStream fos = new FileOutputStream(shareFile)) {
                fos.write(payload);
                fos.flush();
            }

            String savedPath = saveTextToPublicDownloads(
                "jwxs-diagnostic-snapshot.json",
                payload,
                "application/json"
            );
            String msg =
                "已生成脱敏快照（共 " + tableCount + " 段脱敏结构" +
                (!TextUtils.isEmpty(sanitizedApi) ? " + 脱敏课表接口数据" : "") +
                "，已隐藏学号与姓名）。" +
                (TextUtils.isEmpty(savedPath) ? "" : "\n\n已自动保存到：" + savedPath);

            new AlertDialog.Builder(this)
                .setTitle("脱敏快照已生成")
                .setMessage(msg)
                .setPositiveButton("直接回传识别", (d, w) -> {
                    Intent result = new Intent();
                    result.putExtra(RESULT_TYPE, RESULT_TYPE_DIAGNOSTIC);
                    File tempFile = new File(
                        getCacheDir(),
                        "jwxs-diagnostic-" + System.currentTimeMillis() + ".json"
                    );
                    try (FileOutputStream fos = new FileOutputStream(tempFile)) {
                        fos.write(obj.toString().getBytes(StandardCharsets.UTF_8));
                        result.putExtra(RESULT_DIAGNOSTIC_FILE_PATH, tempFile.getAbsolutePath());
                    } catch (Exception fileErr) {
                        String compact = obj.toString();
                        if (compact.length() < 180000) {
                            result.putExtra(RESULT_DIAGNOSTIC_JSON, compact);
                        }
                    }
                    setResult(RESULT_OK, result);
                    finish();
                })
                .setNeutralButton("分享快照文件", (d, w) -> {
                    try {
                        Uri shareUri = FileProvider.getUriForFile(
                            this,
                            getPackageName() + ".fileprovider",
                            shareFile
                        );
                        Intent sendIntent = new Intent(Intent.ACTION_SEND);
                        sendIntent.setType("application/json");
                        sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                        sendIntent.putExtra(Intent.EXTRA_SUBJECT, "jwxs-diagnostic-snapshot.json");
                        sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(sendIntent, "分享脱敏快照 JSON"));
                    } catch (Exception err) {
                        Toast.makeText(this, "分享失败：" + err.getMessage(), Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("复制 JSON", (d, w) -> {
                    if (snapshotJson.length() > 180000) {
                        Toast.makeText(
                            this,
                            "快照内容较大，请直接使用「直接回传识别」或「分享快照文件」",
                            Toast.LENGTH_LONG
                        ).show();
                        return;
                    }
                    try {
                        ClipboardManager cmgr =
                            (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cmgr != null) {
                            cmgr.setPrimaryClip(
                                ClipData.newPlainText("jwxs-diagnostic-snapshot", snapshotJson)
                            );
                            Toast.makeText(this, "已复制脱敏快照 JSON 到剪贴板", Toast.LENGTH_SHORT).show();
                        }
                    } catch (Exception err) {
                        Toast.makeText(
                            this,
                            "剪贴板写入受限，请改用「直接回传识别」或「分享快照文件」",
                            Toast.LENGTH_LONG
                        ).show();
                    }
                })
                .show();
        } catch (Exception e) {
            Toast.makeText(this, "生成脱敏快照失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    private String embedCapturedJsonIntoHtml(String html, String apiJson) {
        if (TextUtils.isEmpty(html) || TextUtils.isEmpty(apiJson)) return html;
        String safeJson = apiJson.replace("</", "<\\/");
        String tag = "\n<script type=\"application/json\" id=\"campusflow-captured-schedule\">" +
            safeJson +
            "</script>\n";
        int idx = html.toLowerCase(Locale.ROOT).lastIndexOf("</body>");
        if (idx >= 0) {
            return html.substring(0, idx) + tag + html.substring(idx);
        }
        return html + tag;
    }

    private void exportCurrentPageHtml() {
        if (webView == null) return;
        Toast.makeText(this, "正在导出当前网页 HTML...", Toast.LENGTH_SHORT).show();
        webView.evaluateJavascript(EXPORT_HTML_JS, value -> {
            if (value == null || "null".equals(value)) {
                Toast.makeText(this, "未读取到网页源码，请等待页面加载完成", Toast.LENGTH_SHORT).show();
                return;
            }
            try {
                Object parsedToken = new JSONTokener(value).nextValue();
                String jsonStr = parsedToken instanceof String ? (String) parsedToken : value;
                JSONObject obj = new JSONObject(jsonStr);
                if (!obj.optBoolean("ok", false)) {
                    Toast.makeText(
                        this,
                        "导出 HTML 失败：" + obj.optString("error", "未知错误"),
                        Toast.LENGTH_LONG
                    ).show();
                    return;
                }
                String baseHtml = obj.optString("html", "");
                if (TextUtils.isEmpty(baseHtml)) {
                    Toast.makeText(this, "当前页面 HTML 为空", Toast.LENGTH_SHORT).show();
                    return;
                }
                String pageUrl = obj.optString("pageUrl", currentTargetUrl);
                String pageTitle = obj.optString("title", "");
                String captured = obj.optString("capturedApiJson", "");
                if (TextUtils.isEmpty(captured)) {
                    fetchZhengfangApiWithTimeout(apiJson -> {
                        String fullHtml = !TextUtils.isEmpty(apiJson)
                            ? embedCapturedJsonIntoHtml(baseHtml, apiJson)
                            : baseHtml;
                        presentExportHtmlDialog(pageUrl, pageTitle, fullHtml);
                    });
                } else {
                    String fullHtml = embedCapturedJsonIntoHtml(baseHtml, captured);
                    presentExportHtmlDialog(pageUrl, pageTitle, fullHtml);
                }
            } catch (Exception e) {
                Toast.makeText(this, "导出 HTML 失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void presentExportHtmlDialog(String pageUrl, String pageTitle, String fullHtml) {
        if (isFinishing() || isDestroyed()) return;
        try {
            byte[] payload = fullHtml.getBytes(StandardCharsets.UTF_8);
            String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
            String fileName = "jwxs-timetable-" + stamp + ".html";

            File shareDir = new File(getCacheDir(), "shared");
            if (!shareDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                shareDir.mkdirs();
            }
            File shareFile = new File(shareDir, fileName);
            try (FileOutputStream fos = new FileOutputStream(shareFile)) {
                fos.write(payload);
                fos.flush();
            }

            String savedPath = saveTextToPublicDownloads(fileName, payload, "text/html");
            long sizeKb = Math.max(1L, Math.round(payload.length / 1024.0));
            String msg =
                "已保存当前教务网页源码（约 " + sizeKb + " KB）。" +
                (TextUtils.isEmpty(savedPath) ? "" : "\n\n保存路径：" + savedPath) +
                "\n\n可直接点击下方按钮立即解析，或在「PDF / HTML 导入」中选取此文件。";

            new AlertDialog.Builder(this)
                .setTitle("网页 HTML 已导出")
                .setMessage(msg)
                .setPositiveButton("直接导入此 HTML", (d, w) -> {
                    try {
                        JSONObject extractPayload = new JSONObject();
                        extractPayload.put("pageUrl", pageUrl != null ? pageUrl : "");
                        extractPayload.put("title", pageTitle != null ? pageTitle : "");
                        extractPayload.put("tablesHtml", new JSONArray());
                        extractPayload.put("fallbackHtml", fullHtml);
                        extractPayload.put("rawText", "");
                        finishExtractWithPayload(extractPayload);
                    } catch (Exception err) {
                        Toast.makeText(this, "导入失败：" + err.getMessage(), Toast.LENGTH_SHORT).show();
                    }
                })
                .setNeutralButton("分享 HTML 文件", (d, w) -> {
                    try {
                        Uri shareUri = FileProvider.getUriForFile(
                            this,
                            getPackageName() + ".fileprovider",
                            shareFile
                        );
                        Intent sendIntent = new Intent(Intent.ACTION_SEND);
                        sendIntent.setType("text/html");
                        sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                        sendIntent.putExtra(Intent.EXTRA_SUBJECT, fileName);
                        sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(sendIntent, "分享教务网页 HTML"));
                    } catch (Exception err) {
                        Toast.makeText(this, "分享失败：" + err.getMessage(), Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("关闭", null)
                .show();
        } catch (Exception e) {
            Toast.makeText(this, "保存 HTML 失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            hideErrorBanner();
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        pendingApiCallbacks.clear();
        mainHandler.removeCallbacksAndMessages(null);
        if (isKeepLoginSessionEnabled()) {
            try {
                CookieManager.getInstance().flush();
            } catch (Exception ignored) {}
        } else {
            clearSessionCookiesAndStorage(false);
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
        }
        super.onDestroy();
    }

    private SharedPreferences getBrowserPrefs() {
        return getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
    }

    private boolean isKeepLoginSessionEnabled() {
        return getBrowserPrefs().getBoolean(KEY_KEEP_LOGIN, true);
    }

    private void setKeepLoginSessionEnabled(boolean enabled) {
        getBrowserPrefs().edit().putBoolean(KEY_KEEP_LOGIN, enabled).apply();
        refreshAccountButtonBadge();
    }

    private boolean isAutoFillEnabled() {
        return getBrowserPrefs().getBoolean(KEY_AUTO_FILL, true);
    }

    private void setAutoFillEnabled(boolean enabled) {
        getBrowserPrefs().edit().putBoolean(KEY_AUTO_FILL, enabled).apply();
    }

    private void refreshAccountButtonBadge() {
        if (accountBtn == null) return;
        boolean keep = isKeepLoginSessionEnabled();
        accountBtn.setText(keep ? "账号·保活" : "账号");
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(keep ? "#ECFDF5" : "#F1F5F9"));
        bg.setCornerRadius(dp(10));
        accountBtn.setBackground(bg);
        accountBtn.setTextColor(Color.parseColor(keep ? "#047857" : "#475569"));
    }

    private String extractHost(String url) {
        if (TextUtils.isEmpty(url)) return "";
        try {
            String host = Uri.parse(url).getHost();
            return host != null ? host : "";
        } catch (Exception e) {
            return "";
        }
    }

    private void clearSessionCookiesAndStorage(boolean reloadPage) {
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.removeAllCookies(null);
            cm.flush();
        } catch (Exception ignored) {}
        try {
            WebStorage.getInstance().deleteAllData();
        } catch (Exception ignored) {}
        lastAutoFilledUrl = "";
        if (reloadPage && webView != null) {
            webView.reload();
            Toast.makeText(this, "已清除登录 Cookie 并刷新页面", Toast.LENGTH_SHORT).show();
        }
    }

    @RequiresApi(api = Build.VERSION_CODES.M)
    private SecretKey getOrCreateAccountKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(KEYSTORE_ALIAS)) {
            KeyGenerator kg = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                "AndroidKeyStore"
            );
            kg.init(
                new KeyGenParameterSpec.Builder(
                    KEYSTORE_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
            );
            return kg.generateKey();
        }
        return (SecretKey) ks.getKey(KEYSTORE_ALIAS, null);
    }

    private JSONArray loadSavedAccounts() {
        SharedPreferences prefs = getBrowserPrefs();
        String enc = prefs.getString(KEY_ACCOUNTS_ENC, null);
        if (!TextUtils.isEmpty(enc) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                byte[] combined = Base64.decode(enc, Base64.NO_WRAP);
                if (combined.length > 12) {
                    byte[] iv = new byte[12];
                    byte[] cipherBytes = new byte[combined.length - 12];
                    System.arraycopy(combined, 0, iv, 0, 12);
                    System.arraycopy(combined, 12, cipherBytes, 0, cipherBytes.length);
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(
                        Cipher.DECRYPT_MODE,
                        getOrCreateAccountKey(),
                        new GCMParameterSpec(128, iv)
                    );
                    String json = new String(cipher.doFinal(cipherBytes), StandardCharsets.UTF_8);
                    return new JSONArray(json);
                }
            } catch (Exception ignored) {}
        }
        String plain = prefs.getString(KEY_ACCOUNTS_PLAIN, null);
        if (!TextUtils.isEmpty(plain)) {
            try {
                return new JSONArray(plain);
            } catch (Exception ignored) {}
        }
        return new JSONArray();
    }

    private void saveAccountsArray(JSONArray arr) {
        String json = arr.toString();
        SharedPreferences.Editor editor = getBrowserPrefs().edit();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, getOrCreateAccountKey());
                byte[] iv = cipher.getIV();
                byte[] cipherBytes = cipher.doFinal(json.getBytes(StandardCharsets.UTF_8));
                byte[] combined = new byte[iv.length + cipherBytes.length];
                System.arraycopy(iv, 0, combined, 0, iv.length);
                System.arraycopy(cipherBytes, 0, combined, iv.length, cipherBytes.length);
                editor.putString(KEY_ACCOUNTS_ENC, Base64.encodeToString(combined, Base64.NO_WRAP));
                editor.remove(KEY_ACCOUNTS_PLAIN);
                editor.apply();
                return;
            } catch (Exception ignored) {}
        }
        editor.putString(KEY_ACCOUNTS_PLAIN, json);
        editor.apply();
    }

    private void upsertSavedAccount(String host, String username, String password) {
        if (TextUtils.isEmpty(username)) return;
        JSONArray current = loadSavedAccounts();
        JSONArray next = new JSONArray();
        try {
            JSONObject entry = new JSONObject();
            entry.put("id", "acct-" + System.currentTimeMillis());
            entry.put("host", host != null ? host : "");
            entry.put("username", username.trim());
            entry.put("password", password != null ? password : "");
            next.put(entry);

            for (int i = 0; i < current.length(); i++) {
                JSONObject item = current.optJSONObject(i);
                if (item == null) continue;
                boolean same =
                    username.trim().equals(item.optString("username", "")) &&
                    (host != null ? host : "").equals(item.optString("host", ""));
                if (!same && next.length() < 20) {
                    next.put(item);
                }
            }
            saveAccountsArray(next);
        } catch (Exception ignored) {}
    }

    private void deleteSavedAccountAt(int idx) {
        JSONArray current = loadSavedAccounts();
        JSONArray next = new JSONArray();
        for (int i = 0; i < current.length(); i++) {
            if (i != idx) {
                JSONObject item = current.optJSONObject(i);
                if (item != null) next.put(item);
            }
        }
        saveAccountsArray(next);
    }

    private String buildFillCredentialsJs(String username, String password, boolean onlyIfEmpty) {
        String uLit = JSONObject.quote(username != null ? username : "");
        String pLit = JSONObject.quote(password != null ? password : "");
        String emptyFlag = onlyIfEmpty ? "true" : "false";
        return "(function() {" +
            "  try {" +
            "    function isVis(el) {" +
            "      if (!el || el.disabled || el.readOnly) return false;" +
            "      var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;" +
            "      return Boolean(r && r.width > 0 && r.height > 0);" +
            "    }" +
            "    function setVal(el, v) {" +
            "      var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');" +
            "      if (setter && setter.set) setter.set.call(el, v); else el.value = v;" +
            "      el.dispatchEvent(new Event('input', { bubbles: true }));" +
            "      el.dispatchEvent(new Event('change', { bubbles: true }));" +
            "    }" +
            "    function fillDoc(doc) {" +
            "      var pws = Array.from(doc.querySelectorAll('input[type=\"password\"]')).filter(isVis);" +
            "      if (pws.length > 0) {" +
            "        var pw = pws[0];" +
            "        if (" + emptyFlag + " && (pw.value || '').length > 0) return 'already_filled';" +
            "        var scope = pw.form || doc;" +
            "        var texts = Array.from(scope.querySelectorAll('input:not([type]), input[type=\"text\"], input[type=\"email\"], input[type=\"tel\"], input[type=\"number\"]')).filter(function(el) {" +
            "          if (!isVis(el)) return false;" +
            "          var h = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();" +
            "          return !/captcha|yzm|code|verify|验证码/.test(h);" +
            "        });" +
            "        var u = texts.find(function(el) {" +
            "          var h = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();" +
            "          return /user|account|name|login|xh|yhm|sno|stu|id|账号|学号|用户名/.test(h);" +
            "        }) || texts[0];" +
            "        if (u && " + uLit + ") setVal(u, " + uLit + ");" +
            "        if (" + pLit + ") setVal(pw, " + pLit + ");" +
            "        return 'filled';" +
            "      }" +
            "      var frames = Array.from(doc.querySelectorAll('iframe, frame'));" +
            "      for (var i = 0; i < frames.length; i++) {" +
            "        try { if (frames[i].contentDocument) { var r = fillDoc(frames[i].contentDocument); if (r !== 'none') return r; } } catch (e) {}" +
            "      }" +
            "      return 'none';" +
            "    }" +
            "    return fillDoc(document);" +
            "  } catch (err) { return 'error'; }" +
            "})();";
    }

    private void tryAutoFillForUrl(String url) {
        if (!isAutoFillEnabled() || webView == null || TextUtils.isEmpty(url) || "about:blank".equals(url)) {
            return;
        }
        if (url.equals(lastAutoFilledUrl)) return;
        String host = extractHost(url);
        if (TextUtils.isEmpty(host)) return;

        JSONArray list = loadSavedAccounts();
        JSONObject matched = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.optJSONObject(i);
            if (item == null) continue;
            String itemHost = item.optString("host", "");
            if (TextUtils.isEmpty(itemHost) || host.equals(itemHost)) {
                matched = item;
                break;
            }
        }
        if (matched == null) return;

        String username = matched.optString("username", "");
        String password = matched.optString("password", "");
        if (TextUtils.isEmpty(username) && TextUtils.isEmpty(password)) return;

        webView.evaluateJavascript(buildFillCredentialsJs(username, password, true), val -> {
            if (val != null && val.contains("filled")) {
                lastAutoFilledUrl = url;
                Toast.makeText(
                    this,
                    "已自动填充账号「" + username + "」",
                    Toast.LENGTH_SHORT
                ).show();
            }
        });
    }

    private void capturePageAccountAndSave(Runnable onSaved) {
        if (webView == null) return;
        webView.evaluateJavascript(CAPTURE_CREDENTIALS_JS, val -> {
            if (val == null || "null".equals(val)) {
                Toast.makeText(this, "未检测到当前页输入框内容", Toast.LENGTH_SHORT).show();
                return;
            }
            try {
                Object token = new JSONTokener(val).nextValue();
                String jsonStr = token instanceof String ? (String) token : val;
                JSONObject obj = new JSONObject(jsonStr);
                if (!obj.optBoolean("found", false)) {
                    Toast.makeText(this, "请先在网页输入学号和密码后再点击保存", Toast.LENGTH_SHORT).show();
                    return;
                }
                String username = obj.optString("username", "").trim();
                String password = obj.optString("password", "");
                if (TextUtils.isEmpty(username)) {
                    Toast.makeText(this, "未识别到学号/账号输入框，可使用手动添加", Toast.LENGTH_SHORT).show();
                    return;
                }
                upsertSavedAccount(extractHost(currentTargetUrl), username, password);
                Toast.makeText(this, "已加密保存账号「" + username + "」", Toast.LENGTH_SHORT).show();
                if (onSaved != null) onSaved.run();
            } catch (Exception e) {
                Toast.makeText(this, "保存账号失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void showAddAccountDialog(Runnable onSaved) {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(dp(18), dp(10), dp(18), dp(4));

        EditText userField = new EditText(this);
        userField.setHint("学号 / 教务账号");
        userField.setSingleLine(true);

        EditText passField = new EditText(this);
        passField.setHint("登录密码（本机加密保存）");
        passField.setSingleLine(true);
        passField.setInputType(
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD
        );

        container.addView(userField);
        container.addView(passField);

        new AlertDialog.Builder(this)
            .setTitle("添加本地教务账号")
            .setView(container)
            .setPositiveButton("保存", (d, w) -> {
                String u = userField.getText().toString().trim();
                String p = passField.getText().toString();
                if (TextUtils.isEmpty(u)) {
                    Toast.makeText(this, "账号不能为空", Toast.LENGTH_SHORT).show();
                    return;
                }
                upsertSavedAccount(extractHost(currentTargetUrl), u, p);
                Toast.makeText(this, "已保存账号「" + u + "」", Toast.LENGTH_SHORT).show();
                if (onSaved != null) onSaved.run();
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void showAccountManagerDialog() {
        ScrollView scroll = new ScrollView(this);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(18), dp(10), dp(18), dp(10));
        scroll.addView(body);

        CheckBox keepChk = new CheckBox(this);
        keepChk.setText("记录登录状态（保留教务 Cookie，免重复登录）");
        keepChk.setChecked(isKeepLoginSessionEnabled());
        keepChk.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        keepChk.setOnCheckedChangeListener((b, checked) -> {
            setKeepLoginSessionEnabled(checked);
            if (!checked) {
                Toast.makeText(this, "关闭浏览器窗口后将自动清理登录态", Toast.LENGTH_SHORT).show();
            }
        });

        CheckBox autoFillChk = new CheckBox(this);
        autoFillChk.setText("进入登录页时自动填充已保存账号");
        autoFillChk.setChecked(isAutoFillEnabled());
        autoFillChk.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        autoFillChk.setOnCheckedChangeListener((b, checked) -> setAutoFillEnabled(checked));

        body.addView(keepChk);
        body.addView(autoFillChk);

        TextView listHeader = new TextView(this);
        listHeader.setText("已保存的本地账号（AES 加密存储）：");
        listHeader.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        listHeader.setTextColor(Color.parseColor("#475569"));
        LinearLayout.LayoutParams hdrParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        hdrParams.setMargins(0, dp(10), 0, dp(6));
        listHeader.setLayoutParams(hdrParams);
        body.addView(listHeader);

        LinearLayout listContainer = new LinearLayout(this);
        listContainer.setOrientation(LinearLayout.VERTICAL);
        body.addView(listContainer);

        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("内置浏览器账号与登录态")
            .setView(scroll)
            .setNegativeButton("关闭", null)
            .create();

        final Runnable[] renderListRef = new Runnable[1];
        renderListRef[0] = () -> {
            listContainer.removeAllViews();
            JSONArray accounts = loadSavedAccounts();
            if (accounts.length() == 0) {
                TextView emptyTv = new TextView(this);
                emptyTv.setText("暂无已保存账号，可点击下方按钮保存当前页已填账号或手动添加。");
                emptyTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
                emptyTv.setTextColor(Color.parseColor("#64748B"));
                emptyTv.setPadding(0, dp(4), 0, dp(8));
                listContainer.addView(emptyTv);
                return;
            }
            for (int i = 0; i < accounts.length(); i++) {
                final int idx = i;
                JSONObject item = accounts.optJSONObject(i);
                if (item == null) continue;
                String username = item.optString("username", "");
                String password = item.optString("password", "");
                String host = item.optString("host", "");

                LinearLayout row = new LinearLayout(this);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(Gravity.CENTER_VERTICAL);
                row.setPadding(dp(8), dp(6), dp(8), dp(6));
                GradientDrawable rowBg = new GradientDrawable();
                rowBg.setColor(Color.parseColor("#F1F5F9"));
                rowBg.setCornerRadius(dp(10));
                row.setBackground(rowBg);
                LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                );
                rowParams.setMargins(0, 0, 0, dp(6));
                row.setLayoutParams(rowParams);

                TextView tv = new TextView(this);
                tv.setText(TextUtils.isEmpty(host) ? username : (username + "\n" + host));
                tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
                tv.setTextColor(Color.parseColor("#0F172A"));
                tv.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

                Button fillBtn = buildButton("填充", "#2563EB", "#FFFFFF");
                fillBtn.setOnClickListener(v -> {
                    dialog.dismiss();
                    if (webView != null) {
                        webView.evaluateJavascript(
                            buildFillCredentialsJs(username, password, false),
                            res -> {
                                boolean ok = res != null && res.contains("filled");
                                Toast.makeText(
                                    this,
                                    ok ? "已填充账号「" + username + "」" : "当前页未发现登录密码框",
                                    Toast.LENGTH_SHORT
                                ).show();
                            }
                        );
                    }
                });

                Button delBtn = buildButton("删除", "#FEE2E2", "#DC2626");
                LinearLayout.LayoutParams delParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                );
                delParams.setMargins(dp(6), 0, 0, 0);
                delBtn.setOnClickListener(v -> {
                    deleteSavedAccountAt(idx);
                    renderListRef[0].run();
                });

                row.addView(tv);
                row.addView(fillBtn);
                row.addView(delBtn, delParams);
                listContainer.addView(row);
            }
        };
        renderListRef[0].run();

        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams actContainerParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        actContainerParams.setMargins(0, dp(8), 0, 0);
        actionRow.setLayoutParams(actContainerParams);

        LinearLayout btnPair = new LinearLayout(this);
        btnPair.setOrientation(LinearLayout.HORIZONTAL);
        Button captureBtn = buildButton("保存当前页账号", "#DBEAFE", "#1D4ED8");
        captureBtn.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        captureBtn.setOnClickListener(v -> capturePageAccountAndSave(renderListRef[0]));

        Button addBtn = buildButton("手动添加", "#E2E8F0", "#1E293B");
        LinearLayout.LayoutParams addParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        addParams.setMargins(dp(8), 0, 0, 0);
        addBtn.setLayoutParams(addParams);
        addBtn.setOnClickListener(v -> showAddAccountDialog(renderListRef[0]));

        btnPair.addView(captureBtn);
        btnPair.addView(addBtn);

        LinearLayout cookiePair = new LinearLayout(this);
        cookiePair.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams cookiePairParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cookiePairParams.setMargins(0, dp(8), 0, 0);
        cookiePair.setLayoutParams(cookiePairParams);

        Button exportCookieBtn = buildButton("导出 Cookie", "#E0F2FE", "#0369A1");
        exportCookieBtn.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        exportCookieBtn.setOnClickListener(v -> {
            dialog.dismiss();
            exportCookiesToJson();
        });

        Button importCookieBtn = buildButton("导入 Cookie", "#ECFDF5", "#047857");
        LinearLayout.LayoutParams impCkParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        impCkParams.setMargins(dp(8), 0, 0, 0);
        importCookieBtn.setLayoutParams(impCkParams);
        importCookieBtn.setOnClickListener(v -> {
            dialog.dismiss();
            showImportCookiesDialog();
        });

        cookiePair.addView(exportCookieBtn);
        cookiePair.addView(importCookieBtn);

        Button clearSessBtn = buildButton("清除当前登录 Cookie 并刷新", "#FEE2E2", "#B91C1C");
        LinearLayout.LayoutParams clrParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        clrParams.setMargins(0, dp(8), 0, 0);
        clearSessBtn.setLayoutParams(clrParams);
        clearSessBtn.setOnClickListener(v -> {
            clearSessionCookiesAndStorage(true);
            dialog.dismiss();
        });

        actionRow.addView(btnPair);
        actionRow.addView(cookiePair);
        actionRow.addView(clearSessBtn);
        body.addView(actionRow);

        dialog.show();
    }

    private void recordOrigin(String url) {
        if (TextUtils.isEmpty(url)) return;
        try {
            Uri parsed = Uri.parse(url);
            String scheme = parsed.getScheme();
            String authority = parsed.getEncodedAuthority();
            if (
                ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) &&
                !TextUtils.isEmpty(authority)
            ) {
                visitedOrigins.add(scheme.toLowerCase(Locale.ROOT) + "://" + authority);
            }
        } catch (Exception ignored) {}
    }

    private void exportCookiesToJson() {
        recordOrigin(currentTargetUrl);
        CookieManager cm = CookieManager.getInstance();
        JSONArray cookiesArr = new JSONArray();
        Set<String> dedup = new HashSet<>();

        for (String origin : visitedOrigins) {
            String rawCookieStr = cm.getCookie(origin);
            if (TextUtils.isEmpty(rawCookieStr)) continue;
            Uri u = Uri.parse(origin);
            String host = u.getHost() != null ? u.getHost() : "";
            boolean isSecure = "https".equalsIgnoreCase(u.getScheme());

            String[] pairs = rawCookieStr.split(";");
            for (String pair : pairs) {
                int eqIdx = pair.indexOf('=');
                if (eqIdx <= 0) continue;
                String name = pair.substring(0, eqIdx).trim();
                String value = pair.substring(eqIdx + 1).trim();
                if (TextUtils.isEmpty(name)) continue;
                String dedupKey = host + "|" + name;
                if (!dedup.add(dedupKey)) continue;

                try {
                    JSONObject item = new JSONObject();
                    item.put("name", name);
                    item.put("value", value);
                    item.put("domain", host);
                    item.put("path", "/");
                    item.put("secure", isSecure);
                    item.put("httpOnly", false);
                    cookiesArr.put(item);
                } catch (Exception ignored) {}
            }
        }

        if (cookiesArr.length() == 0) {
            Toast.makeText(this, "当前页面暂无可导出的 Cookie，请先完成登录", Toast.LENGTH_LONG).show();
            return;
        }

        try {
            JSONObject root = new JSONObject();
            root.put("format", "campusflow-cookies-v1");
            root.put(
                "exportedAt",
                new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).format(new Date())
            );
            root.put("sourceUrl", currentTargetUrl);
            root.put("cookies", cookiesArr);

            String jsonText = root.toString(2);
            byte[] payload = jsonText.getBytes(StandardCharsets.UTF_8);

            // Prepare cache share copy
            File shareDir = new File(getCacheDir(), "shared");
            if (!shareDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                shareDir.mkdirs();
            }
            File shareFile = new File(shareDir, "jwxs-cookies.json");
            try (FileOutputStream fos = new FileOutputStream(shareFile)) {
                fos.write(payload);
                fos.flush();
            }

            String savedDisplayPath = saveTextToPublicDownloads("jwxs-cookies.json", payload);

            String msg =
                "已导出 " + cookiesArr.length() + " 条登录 Cookie（可导入电脑端实现免密登录同步）。" +
                (TextUtils.isEmpty(savedDisplayPath) ? "" : "\n\n保存位置：" + savedDisplayPath);

            new AlertDialog.Builder(this)
                .setTitle("Cookie 导出成功")
                .setMessage(msg)
                .setPositiveButton("分享给电脑", (d, w) -> {
                    try {
                        Uri shareUri = FileProvider.getUriForFile(
                            this,
                            getPackageName() + ".fileprovider",
                            shareFile
                        );
                        Intent sendIntent = new Intent(Intent.ACTION_SEND);
                        sendIntent.setType("application/json");
                        sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                        sendIntent.putExtra(Intent.EXTRA_SUBJECT, "jwxs-cookies.json");
                        sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(sendIntent, "分享 Cookie 文件"));
                    } catch (Exception err) {
                        Toast.makeText(this, "分享失败：" + err.getMessage(), Toast.LENGTH_SHORT).show();
                    }
                })
                .setNeutralButton("复制 JSON", (d, w) -> {
                    ClipboardManager cmgr =
                        (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cmgr != null) {
                        cmgr.setPrimaryClip(
                            ClipData.newPlainText("jwxs-cookies", jsonText)
                        );
                        Toast.makeText(this, "已复制 Cookie JSON 到剪贴板", Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("关闭", null)
                .show();
        } catch (Exception e) {
            Toast.makeText(this, "导出 Cookie 失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    private void showImportCookiesDialog() {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(dp(18), dp(10), dp(18), dp(6));

        Button pickFileBtn = buildButton("选择 Cookie JSON / TXT 文件", "#007AFF", "#FFFFFF");
        EditText pasteInput = new EditText(this);
        pasteInput.setHint("或者直接粘贴 jwxs-cookies.json 内容 / k=v Cookie 字符串");
        pasteInput.setMinLines(4);
        pasteInput.setMaxLines(8);
        pasteInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        pasteInput.setGravity(Gravity.TOP | Gravity.START);
        LinearLayout.LayoutParams pasteParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        pasteParams.setMargins(0, dp(10), 0, 0);
        pasteInput.setLayoutParams(pasteParams);

        container.addView(pickFileBtn);
        container.addView(pasteInput);

        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("导入 Cookie 同步登录")
            .setView(container)
            .setPositiveButton("导入粘贴内容", (d, w) -> {
                String txt = pasteInput.getText().toString();
                applyImportedCookies(txt);
            })
            .setNegativeButton("取消", null)
            .create();

        pickFileBtn.setOnClickListener(v -> {
            dialog.dismiss();
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            importCookiesFileLauncher.launch(intent);
        });

        dialog.show();
    }

    private void applyImportedCookies(String rawContent) {
        if (rawContent == null) {
            Toast.makeText(this, "Cookie 内容为空", Toast.LENGTH_SHORT).show();
            return;
        }
        String trimmed = rawContent.replace("\uFEFF", "").trim();
        if (TextUtils.isEmpty(trimmed)) {
            Toast.makeText(this, "Cookie 内容为空", Toast.LENGTH_SHORT).show();
            return;
        }

        try {
            String sourceUrl = currentTargetUrl;
            JSONArray rawCookies = new JSONArray();

            if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
                Object parsed = new JSONTokener(trimmed).nextValue();
                if (parsed instanceof JSONArray) {
                    rawCookies = (JSONArray) parsed;
                } else if (parsed instanceof JSONObject) {
                    JSONObject obj = (JSONObject) parsed;
                    JSONArray arr = obj.optJSONArray("cookies");
                    if (arr != null) rawCookies = arr;
                    String src = obj.optString("sourceUrl", "");
                    if (
                        src.toLowerCase(Locale.ROOT).startsWith("http://") ||
                        src.toLowerCase(Locale.ROOT).startsWith("https://")
                    ) {
                        sourceUrl = src;
                    }
                }
            } else {
                String headerClean = trimmed.replaceFirst("(?i)^Cookie\\s*:\\s*", "");
                String[] pairs = headerClean.split(";+");
                for (String pair : pairs) {
                    int eqIdx = pair.indexOf('=');
                    if (eqIdx <= 0) continue;
                    JSONObject item = new JSONObject();
                    item.put("name", pair.substring(0, eqIdx).trim());
                    item.put("value", pair.substring(eqIdx + 1).trim());
                    rawCookies.put(item);
                }
            }

            if (rawCookies.length() == 0) {
                Toast.makeText(this, "未在内容中识别出有效的 Cookie", Toast.LENGTH_LONG).show();
                return;
            }

            Uri srcUri = Uri.parse(sourceUrl);
            String fallbackScheme = !TextUtils.isEmpty(srcUri.getScheme()) ? srcUri.getScheme() : "https";
            String fallbackHost = !TextUtils.isEmpty(srcUri.getHost())
                ? srcUri.getHost()
                : extractHost(DEFAULT_JWXS_URL);

            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            int importedCount = 0;

            for (int i = 0; i < rawCookies.length(); i++) {
                JSONObject c = rawCookies.optJSONObject(i);
                if (c == null) continue;
                String name = c.optString("name", "").trim();
                String value = c.optString("value", "");
                if (TextUtils.isEmpty(name)) continue;

                String rawDomain = c.optString("domain", "").trim();
                String cleanDomain = rawDomain.startsWith(".") ? rawDomain.substring(1) : rawDomain;
                if (TextUtils.isEmpty(cleanDomain)) cleanDomain = fallbackHost;
                if (TextUtils.isEmpty(cleanDomain)) continue;

                String path = c.optString("path", "/");
                if (TextUtils.isEmpty(path) || !path.startsWith("/")) path = "/";
                boolean secure = c.optBoolean("secure", "https".equalsIgnoreCase(fallbackScheme));
                String scheme = secure ? "https" : fallbackScheme;
                String targetUrl = scheme + "://" + cleanDomain + path;

                StringBuilder header = new StringBuilder();
                header.append(name).append("=").append(value).append("; Path=").append(path);
                if (rawDomain.startsWith(".")) {
                    header.append("; Domain=").append(rawDomain);
                }
                if (secure) {
                    header.append("; Secure");
                }
                cm.setCookie(targetUrl, header.toString());
                importedCount++;
            }

            if (importedCount == 0) {
                Toast.makeText(this, "未能写入任何有效 Cookie", Toast.LENGTH_SHORT).show();
                return;
            }

            cm.flush();
            setKeepLoginSessionEnabled(true);
            Toast.makeText(
                this,
                "已导入 " + importedCount + " 条 Cookie，正在刷新登录状态",
                Toast.LENGTH_LONG
            ).show();

            if (webView != null) {
                String curHost = extractHost(currentTargetUrl);
                String srcHost = extractHost(sourceUrl);
                if (!TextUtils.isEmpty(sourceUrl) && (TextUtils.isEmpty(curHost) || !curHost.equals(srcHost))) {
                    loadUrlClean(sourceUrl);
                } else {
                    webView.reload();
                }
            }
        } catch (Exception e) {
            Toast.makeText(this, "导入 Cookie 失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private Button buildButton(String label, String bgHex, String textHex) {
        return buildStyledButton(label, bgHex, textHex, 10, 12);
    }

    private Button buildCompactButton(String label, String bgHex, String textHex) {
        return buildStyledButton(label, bgHex, textHex, 8, 12);
    }

    private Button buildStyledButton(String label, String bgHex, String textHex, int padHorizDp, int textSp) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setSingleLine(true);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, textSp);
        btn.setTextColor(Color.parseColor(textHex));
        btn.setPadding(dp(padHorizDp), dp(4), dp(padHorizDp), dp(4));
        btn.setMinHeight(dp(34));
        btn.setMinimumHeight(dp(34));
        btn.setMinWidth(0);
        btn.setMinimumWidth(0);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(bgHex));
        bg.setCornerRadius(dp(10));
        btn.setBackground(bg);
        return btn;
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }
}
