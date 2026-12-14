/**
 * Shared DOM extraction scripts injected into every frame of the JWXS browser view.
 * Must be pure, self-contained ES5/ES6 expressions returning JSON-serializable objects.
 */

const AJAX_SNIFFER_SCRIPT = `
(() => {
  try {
    const recordPayload = (win, urlStr, text) => {
      try {
        if (!text || text.length < 10 || text.length > 600000) return;
        const isCandidate =
          text.includes('"kbList"') ||
          text.includes('"xkxx"') ||
          text.includes('"dateList"') ||
          /xskbcx_cxXsgrkb|ajaxStudentSchedule/i.test(String(urlStr || ''));
        if (!isCandidate) return;
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') return;
        const valid =
          (Array.isArray(parsed.kbList) && parsed.kbList.length > 0) ||
          Array.isArray(parsed.xkxx) ||
          Array.isArray(parsed.dateList);
        if (!valid) return;
        let list = win.__campusCapturedPayloads || [];
        const existingIdx = list.indexOf(text);
        if (existingIdx >= 0) list.splice(existingIdx, 1);
        list.push(text);
        if (list.length > 5) list = list.slice(-5);
        win.__campusCapturedPayloads = list;
      } catch (_) {}
    };

    if (window.__campusSnifferInstalled) return;
    window.__campusSnifferInstalled = true;
    window.__campusCapturedPayloads = window.__campusCapturedPayloads || [];

    if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
      const origOpen = window.XMLHttpRequest.prototype.open;
      const origSend = window.XMLHttpRequest.prototype.send;
      window.XMLHttpRequest.prototype.open = function (_method, url) {
        this.__campusReqUrl = String(url || '');
        return origOpen.apply(this, arguments);
      };
      window.XMLHttpRequest.prototype.send = function () {
        const xhr = this;
        if (xhr.addEventListener) {
          xhr.addEventListener('load', () => {
            try {
              if ((!xhr.responseType || xhr.responseType === 'text') && typeof xhr.responseText === 'string') {
                recordPayload(window, xhr.responseURL || xhr.__campusReqUrl || '', xhr.responseText);
              }
            } catch (_) {}
          });
        }
        return origSend.apply(this, arguments);
      };
    }

    if (typeof window.fetch === 'function') {
      const origFetch = window.fetch;
      window.fetch = function (input) {
        const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        const p = origFetch.apply(this, arguments);
        if (p && p.then) {
          p.then((resp) => {
            try {
              if (resp && resp.clone) {
                resp.clone().text().then((t) => recordPayload(window, resp.url || urlStr, t)).catch(() => {});
              }
            } catch (_) {}
          }).catch(() => {});
        }
        return p;
      };
    }
  } catch (_) {}
})();
`;

const EXTRACTION_SCRIPT = `
(() => {
  try {
    const safeStr = (val) => (typeof val === 'string' ? val : String(val || ''));
    const tables = Array.from(document.querySelectorAll('table'));
    const candidateHtml = [];
    const dayPatterns = [
      /星期一|周一|礼拜一|Monday|\\bMon\\b/i,
      /星期二|周二|礼拜二|Tuesday|\\bTue\\b/i,
      /星期三|周三|礼拜三|Wednesday|\\bWed\\b/i,
      /星期四|周四|礼拜四|Thursday|\\bThu\\b/i,
      /星期五|周五|礼拜五|Friday|\\bFri\\b/i,
      /星期六|周六|礼拜六|Saturday|\\bSat\\b/i,
      /星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|\\bSun\\b/i,
    ];
    for (const table of tables) {
      const hasNestedKbTable = Array.from(table.querySelectorAll('table')).some(
        (nt) =>
          Boolean(
            nt.querySelector('.timetable_con, .kbcontent, .kbcontent1, .class_div')
          ) || /kbgrid|kblist|kbtable|coursetable/i.test(safeStr(nt.id))
      );
      if (hasNestedKbTable) {
        continue;
      }
      const text = safeStr(table.textContent).trim();
      const id = safeStr(table.id).toLowerCase();
      const cls = (typeof table.className === 'string' ? table.className : '').toLowerCase();
      const hasKbClass = Boolean(
        table.querySelector('.kbcontent, .kbcontent1, .timetable_con, .course-item, .kb_item, .class_div')
      );
      const weekdayCount = dayPatterns.filter((re) => re.test(text)).length;
      const isListOrFlat =
        (/课表信息|课程信息|课程名称|课程名|上课时间|早读|晚读|时间段/.test(text) &&
          /周数|周次|上课地点|教师|星期|周几|节次/.test(text));

      if (
        hasKbClass ||
        id.includes('kbtable') ||
        id.includes('kbgrid') ||
        id.includes('kblist') ||
        id.includes('ylkbtable') ||
        id.includes('coursetable') ||
        cls.includes('timetable') ||
        weekdayCount >= 2 ||
        isListOrFlat ||
        /考试时间|考试日期|考试安排/.test(text) && /考试科目|课程名称|考场|座位/.test(text)
      ) {
        candidateHtml.push(table.outerHTML);
      }
    }

    const capturedList = Array.isArray(window.__campusCapturedPayloads)
      ? window.__campusCapturedPayloads
      : [];
    const capturedApiJson = capturedList.length > 0 ? capturedList[capturedList.length - 1] : '';

    const hasVisiblePwd = Array.from(
      document.querySelectorAll('input[type="password"]')
    ).some((el) => {
      try {
        const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        return Boolean(rect && rect.height > 0 && rect.width > 0);
      } catch (_) {
        return true;
      }
    });
    const isLoginPage =
      candidateHtml.length === 0 &&
      (hasVisiblePwd || Boolean(document.querySelector('input[type="password"]')));

    let fallbackHtml = '';
    let rawText = '';
    if (capturedApiJson) {
      fallbackHtml = capturedApiJson.slice(0, 600000);
    } else if (candidateHtml.length === 0 && (document.body || document.documentElement)) {
      const eamsScripts = Array.from(document.querySelectorAll('script'))
        .map((s) => s.textContent || '')
        .filter((t) => t.includes('TaskActivity('))
        .join('\\n');
      if (eamsScripts) {
        fallbackHtml = ('<script>' + eamsScripts + '</script>').slice(0, 600000);
      } else if (!isLoginPage) {
        const rootEl = document.body || document.documentElement;
        const clone = rootEl.cloneNode(true);
        clone.querySelectorAll('script, style, noscript, svg').forEach((el) => el.remove());
        fallbackHtml = (clone.innerHTML || clone.outerHTML || '').slice(0, 600000);
        rawText = (clone.textContent || '').slice(0, 120000);
      }
    }

    return {
      pageUrl: window.location.href,
      title: document.title || '',
      tablesHtml: candidateHtml,
      fallbackHtml,
      rawText,
      capturedApiJson,
      isLoginPage: isLoginPage && !fallbackHtml,
      totalTables: tables.length,
    };
  } catch (err) {
    return {
      pageUrl: window.location.href,
      title: document.title || '',
      tablesHtml: [],
      fallbackHtml: '',
      rawText: '',
      capturedApiJson: '',
      error: String(err),
    };
  }
})();
`;

const ZHENGFANG_API_SCRIPT = `
(async () => {
  try {
    const safeStr = (val) => (typeof val === 'string' ? val : String(val || ''));
    if (Array.isArray(window.__campusCapturedPayloads) && window.__campusCapturedPayloads.length > 0) {
      return window.__campusCapturedPayloads[window.__campusCapturedPayloads.length - 1];
    }
    const urlHref = safeStr(window.location.href);
    const readField = (name) => {
      const el = document.getElementById(name) || document.querySelector('select[name="' + name + '"], input[name="' + name + '"]');
      if (!el) return '';
      let v = 'value' in el ? safeStr(el.value).trim() : '';
      if (!v && el.tagName && el.tagName.toLowerCase() === 'select') {
        const opt = el.querySelector('option:checked') || (el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null);
        if (opt) v = safeStr(opt.value).trim();
      }
      return v;
    };
    const xnm = readField('xnm');
    const xqm = readField('xqm');
    const isZfTimetable =
      /xskbcx/i.test(urlHref) ||
      Boolean(document.getElementById('kbgrid_table_0') || document.getElementById('kblist_table') || (xnm && xqm));
    if (!isZfTimetable || typeof fetch !== 'function' || !xnm || !xqm) return '';

    const gnmkdmMatch = urlHref.match(/[?&]gnmkdm=([^&]+)/i);
    const gnmkdm = gnmkdmMatch ? gnmkdmMatch[1] : 'N2151';
    const candidateUrls = [];
    try {
      candidateUrls.push(new URL('xskbcx_cxXsgrkb.html?gnmkdm=' + encodeURIComponent(gnmkdm), urlHref).href);
    } catch (_) {}
    const basePrefix = urlHref.split('/kbcx/')[0];
    if (basePrefix && /^https?:/i.test(basePrefix)) {
      const alt = basePrefix + '/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=' + encodeURIComponent(gnmkdm);
      if (!candidateUrls.includes(alt)) candidateUrls.push(alt);
    }

    for (const apiUrl of candidateUrls) {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timerId = controller ? setTimeout(() => controller.abort(), 3500) : null;
      try {
        const resp = await fetch(apiUrl, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: 'xnm=' + encodeURIComponent(xnm) + '&xqm=' + encodeURIComponent(xqm) + '&kzlx=ck',
          signal: controller ? controller.signal : undefined,
        });
        if (!resp || !resp.ok) continue;
        const textResp = await resp.text();
        const parsedApi = JSON.parse(textResp);
        if (parsedApi && Array.isArray(parsedApi.kbList) && parsedApi.kbList.length > 0) {
          return JSON.stringify(parsedApi);
        }
      } catch (_) {
      } finally {
        if (timerId) clearTimeout(timerId);
      }
    }
    return '';
  } catch (_) {
    return '';
  }
})();
`;

const DIAGNOSTIC_SCRIPT = `
(() => {
  try {
    const safeStr = (val) => (typeof val === 'string' ? val : String(val || ''));
    const maskText = (input) => {
      if (!input) return input;
      return input
        .replace(/\\b\\d{8,14}\\b/g, '[ID_MASKED]')
        .replace(/(学号|姓名|身份证|手机|电话)[：: ]*[^\\s<|"']+/g, '$1:[MASKED]');
    };
    const sanitizeApiPayload = (rawJson) => {
      try {
        const parsed = JSON.parse(rawJson);
        if (parsed && parsed.xsxx && typeof parsed.xsxx === 'object') {
          for (const key of Object.keys(parsed.xsxx)) {
            const lk = key.toLowerCase();
            if (
              lk === 'xh' ||
              lk === 'xm' ||
              lk.includes('xm') ||
              lk.includes('xh') ||
              lk.includes('dh') ||
              lk.includes('sj') ||
              lk.includes('sfzh') ||
              lk.includes('bj')
            ) {
              parsed.xsxx[key] = lk.includes('xh') ? '[ID_MASKED]' : '[MASKED]';
            }
          }
        }
        return maskText(JSON.stringify(parsed));
      } catch (_) {
        return maskText(rawJson);
      }
    };
    const stripTableNoise = (tbl) => {
      const clone = tbl.cloneNode(true);
      clone.querySelectorAll('script, style, noscript, svg').forEach((el) => el.remove());
      return clone.outerHTML || '';
    };
    const dayPatterns = [
      /星期一|周一|礼拜一|Monday|\\bMon\\b/i,
      /星期二|周二|礼拜二|Tuesday|\\bTue\\b/i,
      /星期三|周三|礼拜三|Wednesday|\\bWed\\b/i,
      /星期四|周四|礼拜四|Thursday|\\bThu\\b/i,
      /星期五|周五|礼拜五|Friday|\\bFri\\b/i,
      /星期六|周六|礼拜六|Saturday|\\bSat\\b/i,
      /星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|\\bSun\\b/i,
    ];
    const ranked = Array.from(document.querySelectorAll('table'))
      .filter((t) => safeStr(t.textContent).length > 30)
      .map((t) => {
        const txt = safeStr(t.textContent).trim();
        const id = safeStr(t.id).toLowerCase();
        const cls = (typeof t.className === 'string' ? t.className : '').toLowerCase();
        let score = 0;
        if (t.querySelector('.kbcontent, .kbcontent1, .timetable_con, .course-item, .kb_item, .class_div')) {
          score += 100;
        }
        if (/kbtable|kbgrid|kblist|ylkbtable|coursetable|timetable/.test(id) || /timetable/.test(cls)) {
          score += 80;
        }
        const weekdayCount = dayPatterns.filter((re) => re.test(txt)).length;
        if (weekdayCount >= 2) {
          score += 50 + weekdayCount * 5;
        }
        if (/课表信息|课程信息|课程名称|课程名|上课时间|早读|晚读|时间段/.test(txt) && /周数|周次|上课地点|教师|星期|周几|节次/.test(txt)) {
          score += 45;
        }
        if (t.querySelector('table')) {
          score -= 60;
        }
        score += Math.min(30, txt.length / 200);
        return { table: t, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const tables = [];
    let totalChars = 0;
    for (const item of ranked) {
      const masked = maskText(stripTableNoise(item.table));
      if (tables.length > 0 && totalChars + masked.length > 300000) continue;
      tables.push(masked);
      totalChars += masked.length;
    }

    if (tables.length === 0) {
      const eamsScripts = Array.from(document.querySelectorAll('script'))
        .map((s) => s.textContent || '')
        .filter((t) => t.includes('TaskActivity('))
        .join('\\n');
      if (eamsScripts) {
        tables.push('<script>' + maskText(eamsScripts).slice(0, 300000) + '</script>');
      } else if (document.body) {
        const clone = document.body.cloneNode(true);
        clone.querySelectorAll('script, style, noscript, svg').forEach((el) => el.remove());
        const bodyHtml = maskText(clone.innerHTML || '').trim();
        if (bodyHtml) {
          tables.push('<div data-snapshot-fallback="body">' + bodyHtml.slice(0, 120000) + '</div>');
        }
      }
    }

    const capturedList = Array.isArray(window.__campusCapturedPayloads)
      ? window.__campusCapturedPayloads
      : [];
    const sanitizedApiJson =
      capturedList.length > 0
        ? sanitizeApiPayload(capturedList[capturedList.length - 1]).slice(0, 300000)
        : '';

    return {
      pageUrl: window.location.href,
      title: document.title || '',
      sanitizedTablesHtml: tables,
      sanitizedApiJson,
    };
  } catch (err) {
    return {
      pageUrl: window.location.href,
      title: document.title || '',
      sanitizedTablesHtml: [],
      sanitizedApiJson: '',
      error: String(err),
    };
  }
})();
`;

const EXPORT_HTML_SCRIPT = `
(() => {
  try {
    const safeStr = (val) => (typeof val === 'string' ? val : String(val || ''));
    const dayPatterns = [
      /星期一|周一|礼拜一|Monday|\\bMon\\b/i,
      /星期二|周二|礼拜二|Tuesday|\\bTue\\b/i,
      /星期三|周三|礼拜三|Wednesday|\\bWed\\b/i,
      /星期四|周四|礼拜四|Thursday|\\bThu\\b/i,
      /星期五|周五|礼拜五|Friday|\\bFri\\b/i,
      /星期六|周六|礼拜六|Saturday|\\bSat\\b/i,
      /星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|\\bSun\\b/i,
    ];
    const text = document.body ? safeStr(document.body.textContent).trim() : '';
    let score = Math.min(20, text.length / 300);
    const hasKbTable = Boolean(
      document.querySelector('.timetable_con, .kbcontent, .kbcontent1, .class_div, #kbgrid_table_0, #kblist_table, #courseTable, #kbtable')
    );
    if (hasKbTable) score += 120;
    const hits = dayPatterns.filter((re) => re.test(text)).length;
    if (hits >= 2) score += 40 + hits * 6;

    const rootEl = document.documentElement;
    let html = '';
    if (rootEl) {
      const clone = rootEl.cloneNode(true);
      const head = clone.querySelector('head');
      if (head && !head.querySelector('meta[charset], meta[http-equiv="Content-Type"]')) {
        const meta = document.createElement('meta');
        meta.setAttribute('charset', 'UTF-8');
        head.insertBefore(meta, head.firstChild);
      }
      html = '<!doctype html>\\n' + clone.outerHTML;
    }

    const kbTables = Array.from(document.querySelectorAll('table'))
      .filter((t) => {
        const hasNestedKb = Array.from(t.querySelectorAll('table')).some(
          (nt) =>
            Boolean(nt.querySelector('.timetable_con, .kbcontent, .class_div')) ||
            /kbgrid|kblist|kbtable|coursetable/i.test(safeStr(nt.id))
        );
        if (hasNestedKb) return false;
        return (
          Boolean(t.querySelector('.timetable_con, .kbcontent, .class_div')) ||
          /kbgrid|kblist|kbtable|coursetable/i.test(safeStr(t.id))
        );
      })
      .map((t) => t.outerHTML);

    const capturedList = Array.isArray(window.__campusCapturedPayloads)
      ? window.__campusCapturedPayloads
      : [];
    const capturedApiJson = capturedList.length > 0 ? capturedList[capturedList.length - 1] : '';

    return {
      ok: Boolean(html),
      pageUrl: window.location.href,
      title: document.title || '',
      score,
      hasKbTable: hasKbTable || kbTables.length > 0,
      kbTables,
      html,
      capturedApiJson,
    };
  } catch (err) {
    return { ok: false, score: -1, html: '', kbTables: [], capturedApiJson: '', error: String(err) };
  }
})();
`;

module.exports = {
  EXTRACTION_SCRIPT,
  ZHENGFANG_API_SCRIPT,
  DIAGNOSTIC_SCRIPT,
  AJAX_SNIFFER_SCRIPT,
  EXPORT_HTML_SCRIPT,
};
