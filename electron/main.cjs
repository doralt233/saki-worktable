const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  Notification,
  Tray,
  Menu,
  dialog,
  nativeImage,
  net,
  shell,
  safeStorage,
  session,
  clipboard,
} = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const {
  EXTRACTION_SCRIPT,
  ZHENGFANG_API_SCRIPT,
  DIAGNOSTIC_SCRIPT,
  AJAX_SNIFFER_SCRIPT,
  EXPORT_HTML_SCRIPT,
} = require('./extract-script.cjs');

const DEFAULT_JWXS_URL = 'https://jwxs.tcu.edu.cn/';
const TOOLBAR_HEIGHT = 68;
const EXPANDED_TOOLBAR_HEIGHT = 326;
let currentToolbarHeight = TOOLBAR_HEIGHT;
const APP_ICON_PATH = path.join(
  __dirname,
  process.platform === 'win32' ? 'app-icon.ico' : 'app-icon.png'
);
const TRAY_ICON_PATH = path.join(__dirname, 'app-icon.png');

function resolveDiskIconPath(fileName) {
  const candidates = [
    path.join(process.resourcesPath || '', fileName),
  ];
  if (!__dirname.includes('.asar')) {
    candidates.push(
      path.join(__dirname, fileName),
      path.join(__dirname, '..', 'public', fileName)
    );
  }
  return findExistingFile(candidates);
}

function resolveWindowIcon() {
  const diskPng = resolveDiskIconPath('app-icon.png');
  if (diskPng) {
    const img = nativeImage.createFromPath(diskPng);
    if (!img.isEmpty()) return img;
  }
  if (process.platform === 'win32') {
    const diskIco = resolveDiskIconPath('app-icon.ico');
    if (diskIco) {
      const img = nativeImage.createFromPath(diskIco);
      if (!img.isEmpty()) return img;
      return diskIco;
    }
  }
  if (fs.existsSync(APP_ICON_PATH)) {
    const img = nativeImage.createFromPath(APP_ICON_PATH);
    if (!img.isEmpty()) return img;
  }
  if (fs.existsSync(TRAY_ICON_PATH)) {
    const img = nativeImage.createFromPath(TRAY_ICON_PATH);
    if (!img.isEmpty()) return img;
  }
  return undefined;
}

function resolveNotificationIcon() {
  const diskPng = resolveDiskIconPath('app-icon.png');
  if (diskPng) return diskPng;
  if (fs.existsSync(TRAY_ICON_PATH)) {
    const img = nativeImage.createFromPath(TRAY_ICON_PATH);
    if (!img.isEmpty()) return img;
  }
  return undefined;
}

function ensureWindowsAppIdentity() {
  if (process.platform !== 'win32') return;
  const diskPng = resolveDiskIconPath('app-icon.png');
  const diskIco = resolveDiskIconPath('app-icon.ico');
  const iconUri = diskPng || diskIco;

  // 1. Self-heal HKCU AUMID icon registration (no admin required)
  if (iconUri) {
    const regKey = 'HKCU\\Software\\Classes\\AppUserModelId\\edu.campusflow.app';
    const entries = [
      ['DisplayName', '小祥工作表'],
      ['IconUri', iconUri],
      ['IconBackgroundColor', '0'],
    ];
    for (const [name, value] of entries) {
      try {
        execFile(
          'reg.exe',
          ['add', regKey, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'],
          { windowsHide: true },
          () => {}
        );
      } catch {
        // Ignore registry update error
      }
    }
  }

  // 2. Self-heal broken Start Menu shortcut that causes Windows 11 taskbar/toast blank icons
  try {
    const startMenuPrograms = path.join(
      app.getPath('appData'),
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs'
    );
    const lnkPath = path.join(startMenuPrograms, '小祥工作表.lnk');

    let target = process.execPath;
    let args = '';
    let cwd = path.dirname(process.execPath);
    if (!app.isPackaged) {
      const appDir = path.resolve(__dirname, '..');
      const launcherExe = path.resolve(appDir, '..', '小祥工作表.exe');
      if (fs.existsSync(launcherExe)) {
        target = launcherExe;
        cwd = path.dirname(launcherExe);
      } else {
        args = `"${appDir}"`;
        cwd = appDir;
      }
    }

    let needsRepair = !fs.existsSync(lnkPath);
    if (!needsRepair) {
      try {
        const info = shell.readShortcutLink(lnkPath);
        const targetOk = Boolean(info.target && fs.existsSync(info.target));
        const iconOk = !info.icon || fs.existsSync(info.icon);
        const aumidOk = info.appUserModelId === 'edu.campusflow.app';
        if (!targetOk || !iconOk || !aumidOk) {
          needsRepair = true;
        }
      } catch {
        needsRepair = true;
      }
    }

    if (needsRepair && fs.existsSync(target)) {
      fs.mkdirSync(startMenuPrograms, { recursive: true });
      shell.writeShortcutLink(lnkPath, 'replace', {
        target,
        args,
        cwd,
        icon: diskIco || diskPng || target,
        iconIndex: 0,
        description: '小祥工作表',
        appUserModelId: 'edu.campusflow.app',
      });
    }
  } catch {
    // Ignore shortcut repair failure
  }
}

let mainWindow = null;
let importerWindow = null;
let importerToolbarView = null;
let importerPageView = null;
const trustedImporterSslHosts = new Set();
const pendingImporterSslDecisions = new Map();
let tray = null;
let isQuitting = false;
let minimizeToTrayEnabled = true;
function findExistingFile(candidates) {
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Ignore inaccessible path
    }
  }
  return null;
}

function getDataFilePath() {
  return path.join(app.getPath('userData'), 'campus-flow-data.json');
}

function createTrayIcon() {
  const iconCandidate = resolveDiskIconPath('app-icon.png') || TRAY_ICON_PATH;
  if (iconCandidate && fs.existsSync(iconCandidate)) {
    const img = nativeImage.createFromPath(iconCandidate);
    if (!img.isEmpty()) {
      return img.resize({ width: 20, height: 20 });
    }
  }
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#007AFF"/>
          <stop offset="100%" stop-color="#5856D6"/>
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#g)"/>
      <rect x="16" y="18" width="32" height="28" rx="6" fill="none" stroke="#FFFFFF" stroke-width="3.5"/>
      <line x1="16" y1="27" x2="48" y2="27" stroke="#FFFFFF" stroke-width="3"/>
      <path d="M24 35 L29 40 L40 31" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `.trim();
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 20, height: 20 });
}

function setupTray() {
  if (tray) return;
  try {
    tray = new Tray(createTrayIcon());
    tray.setToolTip('小祥工作表');
    const contextMenu = Menu.buildFromTemplate([
      {
        label: '打开 小祥工作表',
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: '打开教务网页导入',
        click: () => {
          openImporterWindow(DEFAULT_JWXS_URL);
        },
      },
      { type: 'separator' },
      {
        label: '完全退出',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(contextMenu);
    tray.on('double-click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch {
    // Tray may be unsupported on some headless Linux environments
  }
}

function getAutoLaunchOptions(silent = true) {
  const flags = silent ? ['--autostart', '--silent'] : ['--autostart'];
  if (app.isPackaged) {
    return { path: process.execPath, args: flags };
  }
  return {
    path: process.execPath,
    args: [path.resolve(__dirname, '..'), ...flags],
  };
}

function createMainWindow() {
  const wasOpenedAtLogin =
    process.platform === 'darwin' &&
    Boolean(app.getLoginItemSettings().wasOpenedAtLogin);
  const launchedSilently =
    process.argv.includes('--silent') || wasOpenedAtLogin;
  const windowIcon = resolveWindowIcon();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    show: !launchedSilently,
    title: '小祥工作表',
    icon: windowIcon,
    backgroundColor: '#eef4ff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  if (windowIcon) {
    try {
      mainWindow.setIcon(windowIcon);
    } catch {
      // Ignore invalid icon handle
    }
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else if (!app.isPackaged && process.argv.includes('--dev')) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
    if (fs.existsSync(distIndex)) {
      mainWindow.loadFile(distIndex);
    } else {
      mainWindow.loadURL('http://localhost:5173');
    }
  }

  const isAllowedAppUrl = (targetUrl) => {
    if (!targetUrl) return false;
    if (devUrl && targetUrl.startsWith(devUrl)) return true;
    if (!app.isPackaged && process.argv.includes('--dev') && targetUrl.startsWith('http://localhost:5173')) {
      return true;
    }
    const distUrlPrefix = `file://${path.join(__dirname, '..', 'dist').replace(/\\/g, '/')}`;
    const normalizedTarget = targetUrl.replace(/\\/g, '/');
    return normalizedTarget.startsWith(distUrlPrefix) || normalizedTarget.startsWith(`file:///${path.join(__dirname, '..', 'dist').replace(/\\/g, '/')}`);
  };

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedAppUrl(targetUrl)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.on('close', (event) => {
    if (!isQuitting && minimizeToTrayEnabled && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function getBrowserPrefsPath() {
  return path.join(app.getPath('userData'), 'jwxs-browser-prefs.json');
}

function getBrowserAccountsPath() {
  return path.join(app.getPath('userData'), 'jwxs-accounts.json');
}

function loadBrowserPrefs() {
  const defaults = { keepLoginSession: true, autoFill: true };
  try {
    const file = getBrowserPrefsPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      return { ...defaults, ...parsed };
    }
  } catch {
    // Use defaults on parse error
  }
  return defaults;
}

function saveBrowserPrefs(patch) {
  const next = { ...loadBrowserPrefs(), ...patch };
  try {
    const file = getBrowserPrefsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf-8');
  } catch {
    // Ignore disk write error
  }
  return next;
}

function encryptAccountPassword(plain) {
  const raw = String(plain || '');
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return {
        passwordEnc: safeStorage.encryptString(raw).toString('base64'),
        encrypted: true,
      };
    }
  } catch {
    // Fallback below
  }
  return {
    passwordEnc: Buffer.from(raw, 'utf8').toString('base64'),
    encrypted: false,
  };
}

function decryptAccountPassword(passwordEnc, encrypted) {
  if (!passwordEnc) return '';
  try {
    const buf = Buffer.from(passwordEnc, 'base64');
    if (encrypted && safeStorage && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(buf);
    }
    return buf.toString('utf8');
  } catch {
    return '';
  }
}

function loadSavedAccounts() {
  try {
    const file = getBrowserAccountsPath();
    if (fs.existsSync(file)) {
      const list = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (Array.isArray(list)) return list;
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

function saveSavedAccounts(list) {
  try {
    const file = getBrowserAccountsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(list, null, 2), 'utf-8');
  } catch {
    // Ignore write failure
  }
}

function getSanitizedAccounts() {
  return loadSavedAccounts().map((a) => ({
    id: a.id,
    host: a.host || '',
    label: a.label || '',
    username: a.username || '',
    updatedAt: a.updatedAt || '',
  }));
}

function extractHostFromUrl(urlStr) {
  try {
    return new URL(urlStr).host || '';
  } catch {
    return '';
  }
}

async function clearJwxsSessionStorage() {
  try {
    const jwxsSession = session.fromPartition('persist:jwxs');
    await jwxsSession.clearStorageData();
    await jwxsSession.flushStorageData();
  } catch {
    // Ignore cleanup errors
  }
}

function buildFillCredentialsScript(username, password, onlyIfEmpty) {
  const uJson = JSON.stringify(username || '');
  const pJson = JSON.stringify(password || '');
  const emptyFlag = onlyIfEmpty ? 'true' : 'false';
  return `(() => {
    try {
      const isVisible = (el) => {
        if (!el || el.disabled || el.readOnly) return false;
        const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        return Boolean(r && r.width > 0 && r.height > 0);
      };
      const setNativeVal = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(el, val);
        else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const pwInputs = Array.from(document.querySelectorAll('input[type="password"]')).filter(isVisible);
      if (pwInputs.length === 0) return { ok: false, reason: 'no_password_input' };
      const pwInput = pwInputs[0];
      if (${emptyFlag} && (pwInput.value || '').length > 0) {
        return { ok: false, reason: 'already_filled' };
      }
      const rootScope = pwInput.form || document;
      const allTextInputs = Array.from(
        rootScope.querySelectorAll('input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="number"]')
      ).filter((el) => {
        if (!isVisible(el)) return false;
        const hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();
        return !/captcha|yzm|code|verify|验证码/.test(hint);
      });
      let userInput = allTextInputs.find((el) => {
        const hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();
        return /user|account|name|login|xh|yhm|sno|stu|id|账号|学号|用户名/.test(hint);
      });
      if (!userInput && allTextInputs.length > 0) {
        const pwIdx = Array.from(rootScope.querySelectorAll('input')).indexOf(pwInput);
        const beforePw = allTextInputs.filter((el) => Array.from(rootScope.querySelectorAll('input')).indexOf(el) < pwIdx);
        userInput = beforePw[beforePw.length - 1] || allTextInputs[0];
      }
      if (userInput && ${uJson}) {
        setNativeVal(userInput, ${uJson});
      }
      if (${pJson}) {
        setNativeVal(pwInput, ${pJson});
      }
      return { ok: true, filledUser: Boolean(userInput) };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  })()`;
}

const CAPTURE_CREDENTIALS_SCRIPT = `(() => {
  try {
    const isVisible = (el) => {
      if (!el || el.disabled) return false;
      const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      return Boolean(r && r.width > 0 && r.height > 0);
    };
    const pwInputs = Array.from(document.querySelectorAll('input[type="password"]')).filter(isVisible);
    if (pwInputs.length === 0) return { found: false };
    const pwInput = pwInputs[0];
    const rootScope = pwInput.form || document;
    const textInputs = Array.from(
      rootScope.querySelectorAll('input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="number"]')
    ).filter((el) => {
      if (!isVisible(el)) return false;
      const hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();
      return !/captcha|yzm|code|verify|验证码/.test(hint);
    });
    let userInput = textInputs.find((el) => {
      const hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();
      return /user|account|name|login|xh|yhm|sno|stu|id|账号|学号|用户名/.test(hint);
    });
    if (!userInput && textInputs.length > 0) {
      userInput = textInputs[0];
    }
    const username = userInput ? String(userInput.value || '').trim() : '';
    const password = String(pwInput.value || '');
    return { found: Boolean(username || password), username, password };
  } catch (e) {
    return { found: false };
  }
})()`;

async function fillCredentialsAcrossFrames(webContents, username, password, onlyIfEmpty) {
  const frames = webContents.mainFrame.framesInSubtree || [webContents.mainFrame];
  const script = buildFillCredentialsScript(username, password, onlyIfEmpty);
  for (const frame of frames) {
    try {
      const res = await frame.executeJavaScript(script, true);
      if (res && res.ok) return res;
    } catch {
      // Ignore cross-origin frame errors
    }
  }
  return { ok: false };
}

function layoutImporterViews() {
  if (!importerWindow || !importerToolbarView || !importerPageView) return;
  const [width, height] = importerWindow.getContentSize();
  const barH = Math.min(currentToolbarHeight, Math.max(TOOLBAR_HEIGHT, height - 120));
  importerToolbarView.setBounds({
    x: 0,
    y: 0,
    width,
    height: barH,
  });
  importerPageView.setBounds({
    x: 0,
    y: barH,
    width,
    height: Math.max(0, height - barH),
  });
}

function normalizeUrlInput(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return DEFAULT_JWXS_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

const EXAM_EXTRACTION_SCRIPT = `(() => {
  try {
    const body = document.body || document.documentElement;
    if (!body) return { tablesHtml: [], fallbackHtml: '', rawText: '', isLoginPage: false };
    const hasVisiblePwd = Array.from(document.querySelectorAll('input[type="password"]')).some((el) => {
      try {
        const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        return Boolean(rect && rect.width > 0 && rect.height > 0);
      } catch (_) {
        return true;
      }
    });
    const clone = body.cloneNode(true);
    clone.querySelectorAll('script, style, noscript, svg, input, textarea, select').forEach((el) => el.remove());
    const tables = Array.from(clone.querySelectorAll('table, [role=table], [role=grid], .el-table'));
    const tablesHtml = tables.filter((t) => /考试|考场|座位/.test(t.textContent || '')).map((t) => t.outerHTML);
    if (tablesHtml.length === 0 && hasVisiblePwd) {
      return { tablesHtml: [], fallbackHtml: '', rawText: '', isLoginPage: true };
    }
    return {
      tablesHtml,
      fallbackHtml: (clone.innerHTML || '').slice(0, 300000),
      rawText: String(body.innerText || clone.textContent || '').slice(0, 60000),
      isLoginPage: false,
    };
  } catch (err) {
    return { tablesHtml: [], fallbackHtml: '', rawText: '', error: String(err) };
  }
})()`;
let importerExamMode = false;

function openImporterWindow(targetUrl, exam = false) {
  const url = normalizeUrlInput(targetUrl || DEFAULT_JWXS_URL);
  const modeChanged = importerExamMode !== exam;
  importerExamMode = exam;

  if (importerWindow && !importerWindow.isDestroyed()) {
    importerWindow.focus();
    if (modeChanged) importerToolbarView?.webContents.loadFile(path.join(__dirname, 'importer-bar.html'), { query: { mode: exam ? 'exam' : 'course' } });
    if (importerPageView && !importerPageView.webContents.isDestroyed()) {
      importerPageView.webContents.loadURL(url);
    }
    return;
  }

  currentToolbarHeight = TOOLBAR_HEIGHT;
  const prefs = loadBrowserPrefs();
  if (!prefs.keepLoginSession) {
    clearJwxsSessionStorage().catch(() => {});
  }

  const importerIcon = resolveWindowIcon();
  importerWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 860,
    minHeight: 580,
    title: '内置教务网页导入 · 小祥工作表',
    icon: importerIcon,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    parent: mainWindow || undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (importerIcon) {
    try {
      importerWindow.setIcon(importerIcon);
    } catch {
      // Ignore invalid icon handle
    }
  }

  importerToolbarView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'importer-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  importerPageView = new WebContentsView({
    webPreferences: {
      partition: 'persist:jwxs',
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    importerPageView.setBackgroundColor('#ffffff');
  } catch {
    // Ignore on older Electron view runtimes
  }

  importerWindow.contentView.addChildView(importerToolbarView);
  importerWindow.contentView.addChildView(importerPageView);
  layoutImporterViews();

  importerWindow.on('resize', layoutImporterViews);

  importerToolbarView.webContents.loadFile(
    path.join(__dirname, 'importer-bar.html'), { query: { mode: exam ? 'exam' : 'course' } }
  );

  // Redirect popup windows inside the same embedded view so menus inside JWXS work smoothly
  importerPageView.webContents.setWindowOpenHandler(({ url: popupUrl }) => {
    if (popupUrl && /^https?:\/\//i.test(popupUrl)) {
      importerPageView.webContents.loadURL(popupUrl);
    }
    return { action: 'deny' };
  });

  let lastAutoFilledUrl = '';

  const pushUrlToBar = () => {
    if (
      importerToolbarView &&
      !importerToolbarView.webContents.isDestroyed() &&
      importerPageView &&
      !importerPageView.webContents.isDestroyed()
    ) {
      importerToolbarView.webContents.send('importer:url-changed', {
        url: importerPageView.webContents.getURL(),
      });
    }
  };

  const injectSniffer = () => {
    if (!importerPageView || importerPageView.webContents.isDestroyed()) return;
    runScriptAcrossFrames(importerPageView.webContents, AJAX_SNIFFER_SCRIPT).catch(
      () => {}
    );
  };

  importerPageView.webContents.on('dom-ready', injectSniffer);
  importerPageView.webContents.on('did-frame-finish-load', (_ev, _isMainFrame, _frameProcessId, _frameRoutingId) => {
    injectSniffer();
  });
  importerPageView.webContents.on('did-navigate', pushUrlToBar);
  importerPageView.webContents.on('did-navigate-in-page', pushUrlToBar);
  importerPageView.webContents.on('did-finish-load', async () => {
    injectSniffer();
    pushUrlToBar();
    if (!importerPageView || importerPageView.webContents.isDestroyed()) return;
    const currentPrefs = loadBrowserPrefs();
    if (!currentPrefs.autoFill) return;
    const pageUrl = importerPageView.webContents.getURL();
    if (!pageUrl || pageUrl === lastAutoFilledUrl) return;
    const host = extractHostFromUrl(pageUrl);
    if (!host) return;
    const matched = loadSavedAccounts().find(
      (a) => !a.host || a.host === host
    );
    if (!matched) return;
    const pwd = decryptAccountPassword(matched.passwordEnc, matched.encrypted);
    if (!matched.username && !pwd) return;
    const fillRes = await fillCredentialsAcrossFrames(
      importerPageView.webContents,
      matched.username,
      pwd,
      true
    );
    if (fillRes && fillRes.ok) {
      lastAutoFilledUrl = pageUrl;
      if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
        importerToolbarView.webContents.send('importer:status', {
          message: `已自动填充账号 (${matched.username || '已保存'})`,
        });
      }
    }
  });
  importerPageView.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription) => {
      if (
        errorCode !== -3 &&
        importerToolbarView &&
        !importerToolbarView.webContents.isDestroyed()
      ) {
        importerToolbarView.webContents.send('importer:status', {
          message: `加载异常 (${errorDescription})`,
        });
      }
    }
  );

  importerPageView.webContents.loadURL(url).catch(() => {});

  importerWindow.on('closed', () => {
    const closePrefs = loadBrowserPrefs();
    if (!closePrefs.keepLoginSession) {
      clearJwxsSessionStorage().catch(() => {});
    }
    importerWindow = null;
    importerToolbarView = null;
    importerPageView = null;
    currentToolbarHeight = TOOLBAR_HEIGHT;
  });
}

async function runScriptAcrossFrames(webContents, script) {
  let frames = [];
  try {
    frames = (webContents.mainFrame && webContents.mainFrame.framesInSubtree) || [
      webContents.mainFrame,
    ];
  } catch {
    frames = webContents.mainFrame ? [webContents.mainFrame] : [];
  }
  const results = [];
  for (const frame of frames) {
    if (!frame || (typeof frame.isDestroyed === 'function' && frame.isDestroyed()) || frame.detached) {
      continue;
    }
    try {
      const res = await frame.executeJavaScript(script, true);
      if (res) results.push(res);
    } catch {
      // Cross-origin or detached frame; ignore safely
    }
  }
  if (results.length === 0) {
    try {
      const directRes = await webContents.executeJavaScript(script, true);
      if (directRes) results.push(directRes);
    } catch {
      // Ignore direct fallback failure
    }
  }
  return results;
}

function registerIpcHandlers() {
  require('./lan.cjs').registerLan(ipcMain, () => mainWindow);
  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.handle('storage:load', () => {
    const filePath = getDataFilePath();
    const backupPath = `${filePath}.bak`;
    for (const candidate of [filePath, backupPath]) {
      try {
        if (fs.existsSync(candidate)) {
          const raw = fs.readFileSync(candidate, 'utf-8');
          return JSON.parse(raw);
        }
      } catch {
        // Try backup if primary is corrupt
      }
    }
    return null;
  });

  ipcMain.handle('storage:save', (_event, state) => {
    const filePath = getDataFilePath();
    const tmpPath = `${filePath}.tmp`;
    const backupPath = `${filePath}.bak`;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const serialized = JSON.stringify(state, null, 2);
      fs.writeFileSync(tmpPath, serialized, 'utf-8');
      if (fs.existsSync(filePath)) {
        fs.copyFileSync(filePath, backupPath);
      }
      fs.renameSync(tmpPath, filePath);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('settings:minimize-to-tray', (_event, enabled) => {
    minimizeToTrayEnabled = Boolean(enabled);
  });

  ipcMain.handle('settings:auto-launch-get', () => {
    if (process.platform !== 'win32' && process.platform !== 'darwin') {
      return { supported: false, enabled: false, silent: true };
    }
    try {
      const silentCheck = app.getLoginItemSettings(getAutoLaunchOptions(true));
      if (silentCheck.openAtLogin) {
        return { supported: true, enabled: true, silent: true };
      }
      const normalCheck = app.getLoginItemSettings(getAutoLaunchOptions(false));
      if (normalCheck.openAtLogin) {
        return { supported: true, enabled: true, silent: false };
      }
      return { supported: true, enabled: false, silent: true };
    } catch {
      return { supported: false, enabled: false, silent: true };
    }
  });

  ipcMain.handle('settings:auto-launch-set', (_event, payload) => {
    const enabled =
      typeof payload === 'boolean' ? payload : Boolean(payload?.enabled);
    const silent =
      typeof payload === 'object' && payload !== null && 'silent' in payload
        ? Boolean(payload.silent)
        : true;

    if (process.platform !== 'win32' && process.platform !== 'darwin') {
      return {
        ok: false,
        enabled: false,
        silent,
        error: '当前操作系统不支持自动注册开机启动',
      };
    }
    try {
      const silentOpts = getAutoLaunchOptions(true);
      const normalOpts = getAutoLaunchOptions(false);
      // Clear both flag variants first so toggling silent mode never leaves stale entries
      app.setLoginItemSettings({
        openAtLogin: false,
        path: silentOpts.path,
        args: silentOpts.args,
      });
      app.setLoginItemSettings({
        openAtLogin: false,
        path: normalOpts.path,
        args: normalOpts.args,
      });

      if (!enabled) {
        return { ok: true, enabled: false, silent };
      }

      const targetOpts = getAutoLaunchOptions(silent);
      app.setLoginItemSettings({
        openAtLogin: true,
        path: targetOpts.path,
        args: targetOpts.args,
      });
      const verified = app.getLoginItemSettings(targetOpts);
      return {
        ok: true,
        enabled: Boolean(verified.openAtLogin),
        silent,
      };
    } catch (err) {
      return { ok: false, enabled: false, silent, error: String(err) };
    }
  });

  ipcMain.handle('notify:send', (_event, payload) => {
    if (!Notification.isSupported()) return;
    const notif = new Notification({
      title: payload?.title || '小祥工作表 提醒',
      body: payload?.body || '',
      icon: resolveNotificationIcon(),
    });
    notif.on('click', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    notif.show();
  });

  ipcMain.handle('file:export-text', async (_event, options) => {
    try {
      const rawName = (options?.defaultName || 'campus-flow-export.txt').trim();
      const safeName =
        rawName.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-') ||
        'campus-flow-export.txt';
      let defaultDir = '';
      try {
        defaultDir = app.getPath('downloads');
      } catch {
        defaultDir = app.getPath('documents');
      }
      const res = await dialog.showSaveDialog(mainWindow || undefined, {
        defaultPath: defaultDir ? path.join(defaultDir, safeName) : safeName,
        filters: options?.filters || [{ name: 'All Files', extensions: ['*'] }],
      });
      if (res.canceled || !res.filePath) {
        return { ok: false, canceled: true };
      }
      fs.writeFileSync(res.filePath, options?.content || '', 'utf-8');
      return { ok: true, filePath: res.filePath, displayPath: res.filePath };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('jwxs:open', (_event, url, exam) => {
    openImporterWindow(url || DEFAULT_JWXS_URL, exam === true);
    return { ok: true };
  });

  ipcMain.handle('importer:navigate', (_event, url) => {
    if (importerPageView && !importerPageView.webContents.isDestroyed()) {
      importerPageView.webContents.loadURL(normalizeUrlInput(url)).catch(() => {});
    }
  });

  ipcMain.handle('importer:back', () => {
    if (importerPageView?.webContents.canGoBack()) {
      importerPageView.webContents.goBack();
    }
  });

  ipcMain.handle('importer:forward', () => {
    if (importerPageView?.webContents.canGoForward()) {
      importerPageView.webContents.goForward();
    }
  });

  ipcMain.handle('importer:reload', () => {
    importerPageView?.webContents.reload();
  });

  ipcMain.handle('importer:home', () => {
    importerPageView?.webContents.loadURL(DEFAULT_JWXS_URL).catch(() => {});
  });

  ipcMain.handle('importer:extract', async (_event, options) => {
    if (!importerPageView || importerPageView.webContents.isDestroyed()) return;
    const preferAi = Boolean(options && options.preferAi);
    const frameResults = await runScriptAcrossFrames(
      importerPageView.webContents,
      importerExamMode ? EXAM_EXTRACTION_SCRIPT : EXTRACTION_SCRIPT
    );
    const tablesHtml = frameResults.flatMap((r) => r.tablesHtml || []);
    let apiJson =
      frameResults
        .map((r) => r.capturedApiJson || '')
        .find((s) => typeof s === 'string' && s.trim().startsWith('{')) || '';
    if (!apiJson && !importerExamMode) {
      try {
        const apiResults = await runScriptAcrossFrames(
          importerPageView.webContents,
          ZHENGFANG_API_SCRIPT
        );
        apiJson =
          apiResults.find(
            (s) => typeof s === 'string' && s.trim().startsWith('{')
          ) || '';
      } catch {
        // Optional API fetch fallback; DOM path still proceeds
      }
    }
    let fallbackHtml = frameResults
      .map((r) => r.fallbackHtml || '')
      .filter(Boolean)
      .join('\n')
      .slice(0, 600000);
    if (apiJson) {
      fallbackHtml = apiJson.slice(0, 600000);
    }
    let rawText = frameResults
      .map((r) => r.rawText || '')
      .filter(Boolean)
      .join('\n')
      .slice(0, 120000);

    // Direct body rescue if frame loop returned empty HTML/text on a loaded page
    if (tablesHtml.length === 0 && !fallbackHtml && rawText.length <= 40) {
      try {
        const rescue = await importerPageView.webContents.executeJavaScript(
          `(() => ({
            html: document.body ? document.body.innerHTML.slice(0, 600000) : '',
            text: document.body ? (document.body.textContent || '').slice(0, 120000) : ''
          }))()`,
          true
        );
        if (rescue && rescue.html && rescue.html.length > 40) {
          fallbackHtml = rescue.html;
        }
        if (rescue && rescue.text && rescue.text.length > 40) {
          rawText = rescue.text;
        }
      } catch {
        // Ignore rescue error
      }
    }

    let pageScreenshotDataUrl = '';
    if (
      preferAi &&
      tablesHtml.length === 0 &&
      !apiJson &&
      (importerExamMode || (fallbackHtml.length < 200 && rawText.length < 200))
    ) {
      try {
        const capturedImg = await importerPageView.webContents.capturePage();
        if (capturedImg && !capturedImg.isEmpty()) {
          const size = capturedImg.getSize();
          const scaled =
            size.width > 1440 ? capturedImg.resize({ width: 1440 }) : capturedImg;
          const jpegBuf = scaled.toJPEG(82);
          if (jpegBuf && jpegBuf.length > 0) {
            pageScreenshotDataUrl = `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
          }
        }
      } catch {
        // Optional viewport screenshot fallback
      }
    }

    const hasPayload =
      tablesHtml.length > 0 ||
      fallbackHtml.length > 0 ||
      rawText.length > 40 ||
      Boolean(pageScreenshotDataUrl);
    const isLoginPage =
      !hasPayload && frameResults.some((r) => Boolean(r.isLoginPage));
    const scriptError = frameResults.map((r) => r.error || '').filter(Boolean)[0] || '';
    const payload = {
      pageUrl: importerPageView.webContents.getURL(),
      title: importerPageView.webContents.getTitle(),
      tablesHtml,
      fallbackHtml: fallbackHtml || apiJson || undefined,
      rawText: rawText || undefined,
      ...(preferAi ? { preferAi: true } : {}),
      ...(pageScreenshotDataUrl ? { pageScreenshotDataUrl } : {}),
    };

    if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
      importerToolbarView.webContents.send('importer:status', {
        message:
          preferAi && hasPayload
            ? '已抓取页面，正在交由 AI 识别...'
            : tablesHtml.length > 0
              ? `已捕获 ${tablesHtml.length} 个${importerExamMode ? '考试' : '课表'}表格`
              : hasPayload
                ? '已抓取页面结构并回传识别'
                : isLoginPage
                  ? (importerExamMode ? '当前仍为登录页，请先登录后进入考试安排页面' : '当前仍为登录页，请先登录后进入课表')
                  : scriptError
                    ? `页面抓取受阻：${scriptError.slice(0, 40)}`
                    : (importerExamMode ? '未检测到考试安排，请先进入考试安排页面' : '未检测到课表，请先进入课表页面'),
      });
    }

    if (hasPayload && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('jwxs:extracted', payload);
      mainWindow.show();
      mainWindow.focus();
    }

    if (hasPayload && importerWindow && !importerWindow.isDestroyed()) {
      importerWindow.close();
    }
  });

  ipcMain.handle('importer:toggle-panel', (_event, expanded) => {
    currentToolbarHeight = expanded ? EXPANDED_TOOLBAR_HEIGHT : TOOLBAR_HEIGHT;
    layoutImporterViews();
    return { ok: true, expanded: Boolean(expanded) };
  });

  ipcMain.handle('importer:get-account-state', () => {
    const prefs = loadBrowserPrefs();
    const currentUrl =
      importerPageView && !importerPageView.webContents.isDestroyed()
        ? importerPageView.webContents.getURL()
        : '';
    return {
      keepLoginSession: Boolean(prefs.keepLoginSession),
      autoFill: Boolean(prefs.autoFill),
      currentHost: extractHostFromUrl(currentUrl),
      accounts: getSanitizedAccounts(),
    };
  });

  ipcMain.handle('importer:set-prefs', (_event, patch) => {
    const next = saveBrowserPrefs({
      keepLoginSession:
        typeof patch?.keepLoginSession === 'boolean'
          ? patch.keepLoginSession
          : loadBrowserPrefs().keepLoginSession,
      autoFill:
        typeof patch?.autoFill === 'boolean'
          ? patch.autoFill
          : loadBrowserPrefs().autoFill,
    });
    if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
      importerToolbarView.webContents.send('importer:status', {
        message: next.keepLoginSession
          ? '已开启保持登录状态'
          : '已关闭保持登录状态（关闭窗口自动清除）',
      });
    }
    return { ok: true, ...next };
  });

  ipcMain.handle('importer:clear-session', async () => {
    await clearJwxsSessionStorage();
    if (importerPageView && !importerPageView.webContents.isDestroyed()) {
      importerPageView.webContents.reload();
    }
    if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
      importerToolbarView.webContents.send('importer:status', {
        message: '已清除登录 Cookie 与缓存',
      });
    }
    return { ok: true };
  });

  ipcMain.handle('importer:save-account', (_event, payload) => {
    const username = String(payload?.username || '').trim();
    const password = String(payload?.password || '');
    if (!username) {
      return { ok: false, error: '账号不能为空' };
    }
    const currentUrl =
      importerPageView && !importerPageView.webContents.isDestroyed()
        ? importerPageView.webContents.getURL()
        : '';
    const host =
      String(payload?.host || '').trim() || extractHostFromUrl(currentUrl);
    const label = String(payload?.label || '').trim() || host || '教务账号';
    const { passwordEnc, encrypted } = encryptAccountPassword(password);
    const list = loadSavedAccounts();
    const existingIdx = list.findIndex(
      (a) => a.username === username && (a.host || '') === host
    );
    const record = {
      id: existingIdx >= 0 ? list[existingIdx].id : `acct-${Date.now().toString(36)}`,
      host,
      label,
      username,
      passwordEnc,
      encrypted,
      updatedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }
    saveSavedAccounts(list.slice(0, 20));
    return { ok: true, accounts: getSanitizedAccounts() };
  });

  ipcMain.handle('importer:capture-page-account', async () => {
    if (!importerPageView || importerPageView.webContents.isDestroyed()) {
      return { ok: false, error: '浏览器页面未就绪' };
    }
    const frameResults = await runScriptAcrossFrames(
      importerPageView.webContents,
      CAPTURE_CREDENTIALS_SCRIPT
    );
    const hit = frameResults.find((r) => r && r.found && (r.username || r.password));
    if (!hit) {
      return {
        ok: false,
        error: '当前页未检测到已输入的账号或密码，请先在网页输入框中填写',
      };
    }
    if (!hit.username) {
      return { ok: false, error: '未识别到账号文本框内容，可尝试手动输入保存' };
    }
    const host = extractHostFromUrl(importerPageView.webContents.getURL());
    const { passwordEnc, encrypted } = encryptAccountPassword(hit.password || '');
    const list = loadSavedAccounts();
    const existingIdx = list.findIndex(
      (a) => a.username === hit.username && (a.host || '') === host
    );
    const record = {
      id: existingIdx >= 0 ? list[existingIdx].id : `acct-${Date.now().toString(36)}`,
      host,
      label: host || '教务账号',
      username: hit.username,
      passwordEnc,
      encrypted,
      updatedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }
    saveSavedAccounts(list.slice(0, 20));
    if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
      importerToolbarView.webContents.send('importer:status', {
        message: `已保存账号 ${hit.username}`,
      });
    }
    return { ok: true, accounts: getSanitizedAccounts() };
  });

  ipcMain.handle('importer:delete-account', (_event, id) => {
    const next = loadSavedAccounts().filter((a) => a.id !== id);
    saveSavedAccounts(next);
    return { ok: true, accounts: getSanitizedAccounts() };
  });

  ipcMain.handle('importer:fill-account', async (_event, id) => {
    if (!importerPageView || importerPageView.webContents.isDestroyed()) {
      return { ok: false, error: '浏览器页面未就绪' };
    }
    const found = loadSavedAccounts().find((a) => a.id === id);
    if (!found) {
      return { ok: false, error: '未找到该账号记录' };
    }
    const pwd = decryptAccountPassword(found.passwordEnc, found.encrypted);
    const res = await fillCredentialsAcrossFrames(
      importerPageView.webContents,
      found.username,
      pwd,
      false
    );
    if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
      importerToolbarView.webContents.send('importer:status', {
        message: res.ok
          ? `已填充账号 ${found.username}`
          : '当前页未检测到可见的登录密码框',
      });
    }
    return res;
  });

  ipcMain.handle('importer:export-cookies', async (_event, options) => {
    try {
      const jwxsSession = session.fromPartition('persist:jwxs');
      const allCookies = await jwxsSession.cookies.get({});
      if (!allCookies || allCookies.length === 0) {
        if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
          importerToolbarView.webContents.send('importer:status', {
            message: '当前暂无已登录的 Cookie',
          });
        }
        return { ok: false, error: '当前内置浏览器暂无已保存的 Cookie，请先完成登录' };
      }

      const currentUrl =
        importerPageView && !importerPageView.webContents.isDestroyed()
          ? importerPageView.webContents.getURL()
          : DEFAULT_JWXS_URL;
      const exportPayload = {
        format: 'campusflow-cookies-v1',
        exportedAt: new Date().toISOString(),
        sourceUrl: currentUrl,
        cookies: allCookies.map((c) => ({
          name: c.name,
          value: c.value,
          domain: c.domain || '',
          path: c.path || '/',
          secure: Boolean(c.secure),
          httpOnly: Boolean(c.httpOnly),
          ...(typeof c.expirationDate === 'number'
            ? { expirationDate: c.expirationDate }
            : {}),
        })),
      };
      const jsonText = JSON.stringify(exportPayload, null, 2);

      if (options && options.copyOnly) {
        clipboard.writeText(jsonText);
        if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
          importerToolbarView.webContents.send('importer:status', {
            message: `已复制 ${allCookies.length} 条 Cookie JSON`,
          });
        }
        return {
          ok: true,
          count: allCookies.length,
          copied: true,
          jsonText,
        };
      }

      let defaultDir = '';
      try {
        defaultDir = app.getPath('downloads');
      } catch {
        defaultDir = app.getPath('documents');
      }
      const saveRes = await dialog.showSaveDialog(
        importerWindow || mainWindow || undefined,
        {
          defaultPath: defaultDir
            ? path.join(defaultDir, 'jwxs-cookies.json')
            : 'jwxs-cookies.json',
          filters: [{ name: 'Cookie JSON', extensions: ['json', 'txt'] }],
        }
      );
      if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, canceled: true };
      }
      fs.writeFileSync(saveRes.filePath, jsonText, 'utf-8');
      if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
        importerToolbarView.webContents.send('importer:status', {
          message: `已导出 ${allCookies.length} 条 Cookie`,
        });
      }
      return { ok: true, count: allCookies.length, filePath: saveRes.filePath };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('importer:import-cookies', async (_event, rawOptionalText) => {
    try {
      let rawText = typeof rawOptionalText === 'string' ? rawOptionalText : '';
      if (!rawText.trim()) {
        const openRes = await dialog.showOpenDialog(
          importerWindow || mainWindow || undefined,
          {
            properties: ['openFile'],
            filters: [
              { name: 'Cookie 文件 (JSON / TXT)', extensions: ['json', 'txt'] },
              { name: 'All Files', extensions: ['*'] },
            ],
          }
        );
        if (openRes.canceled || !openRes.filePaths?.[0]) {
          return { ok: false, canceled: true };
        }
        rawText = fs.readFileSync(openRes.filePaths[0], 'utf-8');
      }

      const trimmed = rawText.replace(/^\uFEFF/, '').trim();
      if (!trimmed) {
        return { ok: false, error: 'Cookie 文件内容为空' };
      }

      const currentUrl =
        importerPageView && !importerPageView.webContents.isDestroyed()
          ? importerPageView.webContents.getURL()
          : DEFAULT_JWXS_URL;
      let sourceUrl = currentUrl || DEFAULT_JWXS_URL;
      let rawCookies = [];

      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          rawCookies = parsed;
        } else if (parsed && Array.isArray(parsed.cookies)) {
          rawCookies = parsed.cookies;
          if (typeof parsed.sourceUrl === 'string' && /^https?:\/\//i.test(parsed.sourceUrl)) {
            sourceUrl = parsed.sourceUrl;
          }
        }
      } else {
        const headerClean = trimmed.replace(/^Cookie\s*:\s*/i, '');
        rawCookies = headerClean
          .split(/;+/)
          .map((pair) => {
            const eqIdx = pair.indexOf('=');
            if (eqIdx <= 0) return null;
            return {
              name: pair.slice(0, eqIdx).trim(),
              value: pair.slice(eqIdx + 1).trim(),
            };
          })
          .filter(Boolean);
      }

      if (!rawCookies.length) {
        return { ok: false, error: '未在文件中解析出有效 Cookie 数据' };
      }

      let fallbackProto = 'https:';
      let fallbackHost = extractHostFromUrl(sourceUrl) || extractHostFromUrl(DEFAULT_JWXS_URL);
      try {
        fallbackProto = new URL(sourceUrl).protocol || 'https:';
      } catch {
        // Keep https fallback
      }

      const jwxsSession = session.fromPartition('persist:jwxs');
      let importedCount = 0;

      for (const c of rawCookies) {
        if (!c || !c.name) continue;
        const cleanDomain = String(c.domain || '').replace(/^\./, '').trim() || fallbackHost;
        if (!cleanDomain) continue;
        const cookiePath = String(c.path || '/').startsWith('/') ? String(c.path || '/') : '/';
        const proto = c.secure ? 'https:' : fallbackProto;
        const details = {
          url: `${proto}//${cleanDomain}${cookiePath}`,
          name: String(c.name),
          value: String(c.value ?? ''),
          path: cookiePath,
          secure: Boolean(c.secure),
          httpOnly: Boolean(c.httpOnly),
        };
        if (c.domain && String(c.domain).startsWith('.')) {
          details.domain = String(c.domain);
        }
        if (typeof c.expirationDate === 'number' && Number.isFinite(c.expirationDate)) {
          details.expirationDate = c.expirationDate;
        }
        try {
          await jwxsSession.cookies.set(details);
          importedCount++;
        } catch {
          try {
            await jwxsSession.cookies.set({
              ...details,
              url: `http://${cleanDomain}${cookiePath}`,
              secure: false,
            });
            importedCount++;
          } catch {
            // Skip invalid cookie entry
          }
        }
      }

      if (importedCount === 0) {
        return { ok: false, error: '未能写入任何有效 Cookie' };
      }

      await jwxsSession.cookies.flushStore();
      saveBrowserPrefs({ keepLoginSession: true });

      if (importerPageView && !importerPageView.webContents.isDestroyed()) {
        const curHost = extractHostFromUrl(currentUrl);
        if (sourceUrl && (!curHost || curHost !== extractHostFromUrl(sourceUrl))) {
          importerPageView.webContents.loadURL(sourceUrl).catch(() => {});
        } else {
          importerPageView.webContents.reload();
        }
      }
      if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
        importerToolbarView.webContents.send('importer:status', {
          message: `已导入 ${importedCount} 条 Cookie 并刷新`,
        });
      }
      return { ok: true, count: importedCount, keepLoginSession: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  const sanitizeZhengfangApiPayload = (rawJson) => {
    if (!rawJson || typeof rawJson !== 'string') return '';
    let candidate = rawJson;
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
      candidate = JSON.stringify(parsed);
    } catch {
      // Fall back to text masking
    }
    return candidate
      .replace(/\b\d{8,14}\b/g, '[ID_MASKED]')
      .replace(/(学号|姓名|身份证|手机|电话)[：: ]*[^\s<|"']+/g, '$1:[MASKED]');
  };

  ipcMain.handle('importer:diagnostic', async () => {
    if (!importerPageView || importerPageView.webContents.isDestroyed()) return;
    const frameResults = await runScriptAcrossFrames(
      importerPageView.webContents,
      DIAGNOSTIC_SCRIPT
    );
    let sanitizedApiJson =
      frameResults
        .map((r) => r.sanitizedApiJson || '')
        .find((s) => typeof s === 'string' && s.trim().startsWith('{')) || '';
    if (!sanitizedApiJson) {
      try {
        const apiResults = await runScriptAcrossFrames(
          importerPageView.webContents,
          ZHENGFANG_API_SCRIPT
        );
        const rawApi =
          apiResults.find(
            (s) => typeof s === 'string' && s.trim().startsWith('{')
          ) || '';
        if (rawApi) {
          sanitizedApiJson = sanitizeZhengfangApiPayload(rawApi).slice(0, 300000);
        }
      } catch {
        // Optional API snapshot enrichment
      }
    }
    const snapshot = {
      pageUrl: importerPageView.webContents.getURL(),
      title: importerPageView.webContents.getTitle(),
      framesCount: frameResults.length,
      sanitizedTablesHtml: frameResults.flatMap(
        (r) => r.sanitizedTablesHtml || []
      ),
      ...(sanitizedApiJson ? { sanitizedApiJson } : {}),
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('jwxs:diagnostic', snapshot);
      mainWindow.show();
      mainWindow.focus();
    }
    if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
      importerToolbarView.webContents.send('importer:status', {
        message: '已回传脱敏快照',
      });
    }
  });

  ipcMain.handle('importer:export-html', async () => {
    if (!importerPageView || importerPageView.webContents.isDestroyed()) {
      return { ok: false, error: '浏览器页面未就绪' };
    }
    try {
      const frameResults = await runScriptAcrossFrames(
        importerPageView.webContents,
        EXPORT_HTML_SCRIPT
      );
      const validFrames = frameResults
        .filter((r) => r && r.ok && typeof r.html === 'string' && r.html.trim().length > 0)
        .sort((a, b) => (b.score || 0) - (a.score || 0));

      let baseHtml = validFrames[0]?.html || '';
      if (!baseHtml) {
        const fallbackOuter = await importerPageView.webContents.executeJavaScript(
          'document.documentElement ? ("<!doctype html>\\n" + document.documentElement.outerHTML) : ""',
          true
        );
        baseHtml = typeof fallbackOuter === 'string' ? fallbackOuter : '';
      }
      if (!baseHtml.trim()) {
        return { ok: false, error: '当前页面 HTML 内容为空' };
      }

      const extraTables = validFrames
        .slice(1)
        .filter((f) => f.hasKbTable && Array.isArray(f.kbTables))
        .flatMap((f) => f.kbTables);
      if (extraTables.length > 0) {
        const extraBlock = `\n<div data-campusflow-iframe-tables="true" style="display:none">${extraTables.join('\n')}</div>\n`;
        baseHtml = /<\/body>/i.test(baseHtml)
          ? baseHtml.replace(/<\/body>/i, `${extraBlock}</body>`)
          : `${baseHtml}${extraBlock}`;
      }

      let capturedApi =
        validFrames
          .map((f) => f.capturedApiJson || '')
          .find((s) => typeof s === 'string' && s.trim().startsWith('{')) || '';
      if (!capturedApi) {
        try {
          const apiResults = await runScriptAcrossFrames(
            importerPageView.webContents,
            ZHENGFANG_API_SCRIPT
          );
          capturedApi =
            apiResults.find(
              (s) => typeof s === 'string' && s.trim().startsWith('{')
            ) || '';
        } catch {
          // Optional API embedding
        }
      }
      if (capturedApi) {
        const safeJson = capturedApi.replace(/<\//g, '<\\/');
        const scriptTag = `\n<script type="application/json" id="campusflow-captured-schedule">${safeJson}</script>\n`;
        baseHtml = /<\/body>/i.test(baseHtml)
          ? baseHtml.replace(/<\/body>/i, `${scriptTag}</body>`)
          : `${baseHtml}${scriptTag}`;
      }

      let defaultDir = '';
      try {
        defaultDir = app.getPath('downloads');
      } catch {
        defaultDir = app.getPath('documents');
      }
      const saveRes = await dialog.showSaveDialog(
        importerWindow || mainWindow || undefined,
        {
          defaultPath: defaultDir
            ? path.join(defaultDir, 'jwxs-timetable.html')
            : 'jwxs-timetable.html',
          filters: [
            { name: '网页 HTML', extensions: ['html', 'htm'] },
            { name: 'All Files', extensions: ['*'] },
          ],
        }
      );
      if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, canceled: true };
      }
      fs.writeFileSync(saveRes.filePath, baseHtml, 'utf-8');
      if (importerToolbarView && !importerToolbarView.webContents.isDestroyed()) {
        importerToolbarView.webContents.send('importer:status', {
          message: '已导出网页 HTML',
        });
      }
      return { ok: true, filePath: saveRes.filePath };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('shell:open-external', async (_event, url) => {
    const trimmed = String(url || '').trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      return { ok: false, error: '仅支持 http 或 https 链接' };
    }
    await shell.openExternal(trimmed);
    return { ok: true };
  });

  ipcMain.handle('updater:cancel', () => {
    desktopUpdateCancelled = true;
    if (desktopUpdateAbortController) {
      try {
        desktopUpdateAbortController.abort();
      } catch {
        // Ignore abort errors
      }
    }
    return { ok: true };
  });

  ipcMain.handle('updater:install-downloaded', async (_event, options) => {
    const targetFile = getDesktopUpdateFilePath(options?.fileName);
    if (!isValidDesktopPackage(targetFile, path.basename(targetFile))) {
      throw new Error('安装包不存在或已损坏，请重新下载');
    }
    const openErr = await shell.openPath(targetFile);
    if (openErr) {
      throw new Error(`无法启动安装程序：${openErr}`);
    }
    return { status: 'installing' };
  });

  ipcMain.handle('updater:download-and-install', async (_event, options) => {
    const candidates = collectDesktopCandidateUrls(options);
    if (candidates.length === 0) {
      throw new Error('缺少安装包下载地址');
    }
    if (desktopUpdateDownloading) {
      throw new Error('正在下载更新，请稍候');
    }
    desktopUpdateDownloading = true;
    desktopUpdateCancelled = false;

    const targetFile = getDesktopUpdateFilePath(options?.fileName);
    const partFile = `${targetFile}.part`;
    const expectedSha256 = normalizeDesktopSha256(options?.sha256);

    try {
      const updateDir = path.dirname(targetFile);
      if (fs.existsSync(updateDir)) {
        for (const entry of fs.readdirSync(updateDir)) {
          const full = path.join(updateDir, entry);
          if (full !== partFile) {
            try {
              fs.unlinkSync(full);
            } catch {
              // Ignore cleanup errors
            }
          }
        }
      }

      let succeededUrl = null;
      let lastError = null;
      const totalAttempts = candidates.length;

      for (let i = 0; i < totalAttempts; i++) {
        if (desktopUpdateCancelled) {
          try {
            if (fs.existsSync(partFile)) fs.unlinkSync(partFile);
          } catch {}
          throw new Error('Cancelled');
        }
        const candidate = candidates[i];
        try {
          succeededUrl = await downloadDesktopPackageFromUrl(
            candidate,
            partFile,
            expectedSha256,
            i + 1,
            totalAttempts
          );
          break;
        } catch (err) {
          try {
            if (fs.existsSync(partFile)) fs.unlinkSync(partFile);
          } catch {}
          if (desktopUpdateCancelled || String(err?.message || '').includes('Cancelled')) {
            throw new Error('Cancelled');
          }
          lastError = err;
        }
      }

      if (!succeededUrl) {
        const reason = lastError?.message ? String(lastError.message) : '网络异常';
        throw new Error(`所有下载线路均失败（共尝试 ${totalAttempts} 条）：${reason}`);
      }

      if (fs.existsSync(targetFile)) {
        fs.unlinkSync(targetFile);
      }
      fs.renameSync(partFile, targetFile);

      const openErr = await shell.openPath(targetFile);
      if (openErr) {
        throw new Error(`安装包已保存，但拉起安装程序失败：${openErr}`);
      }

      return {
        status: 'installing',
        fileName: path.basename(targetFile),
        verifiedSha256: Boolean(expectedSha256),
        usedUrl: succeededUrl,
      };
    } finally {
      desktopUpdateAbortController = null;
      desktopUpdateDownloading = false;
    }
  });

  ipcMain.handle('ocr:recognize-image', async (_event, pngBase64) => {
    if (process.platform !== 'win32') {
      return {
        ok: false,
        engine: 'none',
        lines: [],
        error: '当前桌面平台暂不支持内置系统 OCR',
      };
    }
    return await runWindowsWinRtOcr(String(pngBase64 || ''));
  });

  ipcMain.handle('ai:chat-completions', async (_event, payload) => {
    const url = String(payload?.url || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, status: 0, body: '', error: '仅支持 http:// 或 https:// API 地址' };
    }
    const apiKey = String(payload?.apiKey || '').trim();
    const bodyStr = JSON.stringify(payload?.body || {});
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const headers = {
        'Content-Type': 'application/json',
      };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      const resp = await net.fetch(url, {
        method: 'POST',
        headers,
        body: bodyStr,
        signal: controller.signal,
      });
      const text = await resp.text();
      return {
        ok: resp.ok,
        status: resp.status,
        body: text,
        error: resp.ok ? undefined : `HTTP ${resp.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        body: '',
        error: controller.signal.aborted
          ? '请求超时（60 秒）'
          : err instanceof Error
            ? err.message
            : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  });
}

function escapePsSingleQuoted(val) {
  return String(val || '').replace(/'/g, "''");
}

function runWindowsWinRtOcr(pngBase64) {
  return new Promise((resolve) => {
    const cleaned = pngBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (!cleaned) {
      resolve({ ok: false, engine: 'winrt', lines: [], error: '空图像数据' });
      return;
    }

    const token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const tmpPng = path.join(os.tmpdir(), `cf-ocr-${token}.png`);
    const tmpJson = path.join(os.tmpdir(), `cf-ocr-${token}.json`);

    try {
      fs.writeFileSync(tmpPng, Buffer.from(cleaned, 'base64'));
    } catch (err) {
      resolve({ ok: false, engine: 'winrt', lines: [], error: String(err) });
      return;
    }

    const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*'
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync('${escapePsSingleQuoted(tmpPng)}')) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $ocr = $null
  foreach ($tag in @('zh-Hans-CN', 'zh-Hans')) {
    try {
      $lang = [Windows.Globalization.Language]::new($tag)
      $candidate = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
      if ($null -ne $candidate) { $ocr = $candidate; break }
    } catch {}
  }
  if ($null -eq $ocr) {
    $ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  }
  if ($null -eq $ocr) {
    throw '未找到可用的 Windows OCR 中文语言包'
  }
  $res = Await ($ocr.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $out = @($res.Lines | ForEach-Object {
    $words = @($_.Words | ForEach-Object {
      @{
        text = $_.Text
        x = [int]$_.BoundingRect.X
        y = [int]$_.BoundingRect.Y
        width = [int]$_.BoundingRect.Width
        height = [int]$_.BoundingRect.Height
      }
    })
    @{ text = $_.Text; words = $words }
  })
  [System.IO.File]::WriteAllText('${escapePsSingleQuoted(tmpJson)}', (ConvertTo-Json -InputObject $out -Depth 4 -Compress), [System.Text.UTF8Encoding]::new($false))
} finally {
  $stream.Dispose()
}
`.trim();

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const child = execFile(
      'powershell.exe',
      [
        '-InputFormat',
        'None',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encoded,
      ],
      { windowsHide: true, timeout: 25000, maxBuffer: 4 * 1024 * 1024 },
      (err, _stdout, stderr) => {
        try {
          if (err) {
            resolve({
              ok: false,
              engine: 'winrt',
              lines: [],
              error: (stderr || err.message || 'Windows OCR 调用失败').trim(),
            });
            return;
          }
          if (!fs.existsSync(tmpJson)) {
            resolve({ ok: true, engine: 'winrt', lines: [] });
            return;
          }
          const raw = fs.readFileSync(tmpJson, 'utf8').replace(/^\uFEFF/, '');
          const parsed = JSON.parse(raw);
          const arr = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
          const lines = arr.map((line) => ({
            text: String(line.text || ''),
            words: (Array.isArray(line.words) ? line.words : line.words ? [line.words] : []).map(
              (w) => ({
                text: String(w.text || ''),
                x: Number(w.x || 0),
                y: Number(w.y || 0),
                width: Number(w.width || 0),
                height: Number(w.height || 0),
              })
            ),
          }));
          resolve({ ok: true, engine: 'winrt', lines });
        } catch (parseErr) {
          resolve({
            ok: false,
            engine: 'winrt',
            lines: [],
            error: String(parseErr),
          });
        } finally {
          try {
            if (fs.existsSync(tmpPng)) fs.unlinkSync(tmpPng);
          } catch {}
          try {
            if (fs.existsSync(tmpJson)) fs.unlinkSync(tmpJson);
          } catch {}
        }
      }
    );
    if (child.stdin) {
      child.stdin.end();
    }
  });
}

let desktopUpdateDownloading = false;
let desktopUpdateCancelled = false;
let desktopUpdateAbortController = null;

function getDesktopUpdateFilePath(rawName) {
  let safeName =
    typeof rawName === 'string' && rawName.trim()
      ? rawName.trim().replace(/[^a-zA-Z0-9._-]/g, '_')
      : 'SakiWorktable-Setup-update.exe';
  if (!/\.(exe|zip)$/i.test(safeName)) {
    safeName = `${safeName}.exe`;
  }
  const updateDir = path.join(app.getPath('temp'), 'saki-worktable-updates');
  fs.mkdirSync(updateDir, { recursive: true });
  return path.join(updateDir, safeName);
}

function normalizeDesktopSha256(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(cleaned) ? cleaned : null;
}

function isValidDesktopPackage(filePath, fileName) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 4096) return false;
    const header = Buffer.alloc(2);
    const fd = fs.openSync(filePath, 'r');
    try {
      const bytesRead = fs.readSync(fd, header, 0, 2, 0);
      if (bytesRead < 2) return false;
    } finally {
      fs.closeSync(fd);
    }
    if (String(fileName || '').toLowerCase().endsWith('.zip')) {
      return header[0] === 0x50 && header[1] === 0x4b; // 'P', 'K'
    }
    return header[0] === 0x4d && header[1] === 0x5a; // 'M', 'Z'
  } catch {
    return false;
  }
}

function collectDesktopCandidateUrls(options) {
  const unique = new Set();
  if (Array.isArray(options?.urls)) {
    for (const item of options.urls) {
      const trimmed = typeof item === 'string' ? item.trim() : '';
      if (/^https?:\/\//i.test(trimmed)) {
        unique.add(trimmed);
      }
    }
  }
  const single = typeof options?.url === 'string' ? options.url.trim() : '';
  if (/^https?:\/\//i.test(single)) {
    unique.add(single);
  }
  return Array.from(unique);
}

function emitDesktopUpdateProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:download-progress', payload);
  }
}

async function downloadDesktopPackageFromUrl(
  sourceUrl,
  partFile,
  expectedSha256,
  attempt,
  totalAttempts
) {
  if (fs.existsSync(partFile)) {
    fs.unlinkSync(partFile);
  }
  emitDesktopUpdateProgress({
    progress: 0,
    downloadedBytes: 0,
    totalBytes: -1,
    sourceUrl,
    attempt,
    totalAttempts,
    stage: 'connecting',
  });

  const controller = new AbortController();
  desktopUpdateAbortController = controller;
  let idleTimedOut = false;
  let idleTimer = null;
  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimedOut = true;
      try {
        controller.abort();
      } catch {}
    }, 20000);
  };
  resetIdleTimer();

  let writeStream = null;
  try {
    const resp = await net.fetch(sourceUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36 SakiWorktable/2.3.1',
        Accept: 'application/octet-stream, */*',
      },
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }

    const totalHeader = resp.headers.get('content-length');
    const total = totalHeader ? Number.parseInt(totalHeader, 10) : -1;
    const totalBytes = Number.isFinite(total) && total > 0 ? total : -1;

    let downloaded = 0;
    let lastPct = -1;
    let lastEmit = 0;
    const hash = expectedSha256 ? crypto.createHash('sha256') : null;

    writeStream = fs.createWriteStream(partFile);
    emitDesktopUpdateProgress({
      progress: 0,
      downloadedBytes: 0,
      totalBytes,
      sourceUrl,
      attempt,
      totalAttempts,
      stage: 'downloading',
    });

    const writeChunk = (buf) =>
      new Promise((resolve, reject) => {
        const ok = writeStream.write(buf, (err) => {
          if (err) reject(err);
        });
        if (ok) {
          resolve();
        } else {
          writeStream.once('drain', resolve);
        }
      });

    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        resetIdleTimer();
        if (desktopUpdateCancelled) {
          throw new Error('Cancelled');
        }
        if (!value || value.length === 0) continue;
        const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        await writeChunk(buf);
        if (hash) hash.update(buf);
        downloaded += buf.length;
        const now = Date.now();
        const pct = totalBytes > 0 ? Math.min(99, Math.floor((downloaded * 100) / totalBytes)) : -1;
        if (pct !== lastPct || now - lastEmit >= 250) {
          lastPct = pct;
          lastEmit = now;
          emitDesktopUpdateProgress({
            progress: pct,
            downloadedBytes: downloaded,
            totalBytes,
            sourceUrl,
            attempt,
            totalAttempts,
            stage: 'downloading',
          });
        }
      }
    } else {
      const arrBuf = await resp.arrayBuffer();
      resetIdleTimer();
      if (desktopUpdateCancelled) {
        throw new Error('Cancelled');
      }
      const buf = Buffer.from(arrBuf);
      await writeChunk(buf);
      if (hash) hash.update(buf);
      downloaded = buf.length;
    }

    await new Promise((resolve, reject) => {
      writeStream.once('error', reject);
      writeStream.end(resolve);
    });
    writeStream = null;

    if (!isValidDesktopPackage(partFile, path.basename(partFile, '.part'))) {
      throw new Error('返回内容不是有效的 Windows 安装包');
    }

    if (hash && expectedSha256) {
      emitDesktopUpdateProgress({
        progress: 99,
        downloadedBytes: downloaded,
        totalBytes: totalBytes > 0 ? totalBytes : downloaded,
        sourceUrl,
        attempt,
        totalAttempts,
        stage: 'verifying',
      });
      const actualSha256 = hash.digest('hex').toLowerCase();
      if (actualSha256 !== expectedSha256) {
        throw new Error('SHA-256 校验未通过');
      }
    }

    emitDesktopUpdateProgress({
      progress: 100,
      downloadedBytes: downloaded,
      totalBytes: totalBytes > 0 ? totalBytes : downloaded,
      sourceUrl,
      attempt,
      totalAttempts,
      stage: 'downloading',
    });

    return sourceUrl;
  } catch (err) {
    if (writeStream) {
      try {
        writeStream.destroy();
      } catch {}
    }
    if (idleTimedOut) {
      throw new Error('下载连接超时');
    }
    throw err;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    if (desktopUpdateAbortController === controller) {
      desktopUpdateAbortController = null;
    }
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  if (process.platform === 'win32') {
    app.setAppUserModelId('edu.campusflow.app');
  }

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else {
      createMainWindow();
    }
  });

  app.whenReady().then(() => {
    ensureWindowsAppIdentity();
    registerIpcHandlers();
    setupTray();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      } else if (mainWindow) {
        mainWindow.show();
      }
    });
  });
}

app.on('certificate-error', (event, webContents, targetUrl, error, _certificate, callback) => {
  if (!importerPageView || importerPageView.webContents.isDestroyed() || webContents !== importerPageView.webContents) {
    return;
  }
  event.preventDefault();
  const host = extractHostFromUrl(targetUrl) || '__default_host__';
  if (trustedImporterSslHosts.has(host)) {
    callback(true);
    return;
  }
  const existing = pendingImporterSslDecisions.get(host);
  if (existing) {
    existing.push(callback);
    return;
  }
  pendingImporterSslDecisions.set(host, [callback]);

  dialog
    .showMessageBox(importerWindow || mainWindow || undefined, {
      type: 'warning',
      title: '校园网证书校验提示',
      message: `教务网页（${host === '__default_host__' ? targetUrl : host}）的 HTTPS 证书未受系统信任`,
      detail: `部分高校教务内网使用自签证书，若拒绝可能导致样式加载不全或黑白页面。错误：${error || 'CERT_ERROR'}\n是否继续信任并访问该站点？`,
      buttons: ['继续访问', '取消'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    })
    .then(({ response }) => {
      const allow = response === 0;
      if (allow) {
        trustedImporterSslHosts.add(host);
      }
      const callbacks = pendingImporterSslDecisions.get(host) || [];
      pendingImporterSslDecisions.delete(host);
      for (const cb of callbacks) {
        try {
          cb(allow);
        } catch {
          // Ignore callback error
        }
      }
    })
    .catch(() => {
      const callbacks = pendingImporterSslDecisions.get(host) || [];
      pendingImporterSslDecisions.delete(host);
      for (const cb of callbacks) {
        try {
          cb(false);
        } catch {
          // Ignore callback error
        }
      }
    });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !minimizeToTrayEnabled) {
    app.quit();
  }
});
