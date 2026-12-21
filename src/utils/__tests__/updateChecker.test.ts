import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_VERSION,
  buildApkCandidateUrls,
  buildWinCandidateUrls,
  checkGithubUpdate,
  compareVersions,
  formatDisplayVersion,
  getDownloadSourceLabel,
  normalizeSha256,
  normalizeVersion,
  parseStaticManifest,
  shouldPromptUpdate,
} from '@/utils/updateChecker';

describe('updateChecker', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('版本号规范化、去 .0 展示与语义化比较正确', () => {
    expect(normalizeVersion('2.2')).toBe('v2.2');
    expect(normalizeVersion('V2.2.1')).toBe('v2.2.1');
    expect(formatDisplayVersion('2.2.0')).toBe('v2.2');
    expect(formatDisplayVersion('2.2.1')).toBe('v2.2.1');
    expect(APP_VERSION).toBe('v2.4.1');

    expect(compareVersions('v1.10.0', 'v1.9.0')).toBe(1);
    expect(compareVersions('v2.2', 'v2.2.0')).toBe(0);
    expect(compareVersions('v2.2.1', 'v2.2')).toBe(1);
    expect(compareVersions('v2.1', 'v2.2')).toBe(-1);
  });

  it('SHA-256 校验规范化拒绝非法摘要', () => {
    const valid = 'a'.repeat(64);
    expect(normalizeSha256(`  ${valid.toUpperCase()}  `)).toBe(valid);
    expect(normalizeSha256('abc123')).toBeUndefined();
    expect(normalizeSha256('z'.repeat(64))).toBeUndefined();
  });

  it('静态 version.json 解析支持双端字段并过滤非法镜像', () => {
    const parsed = parseStaticManifest({
      version: '2.2.0',
      name: '小祥工作表 V2.2',
      apkUrl: 'https://github.com/doralt233/saki-worktable/releases/download/v2.2/SakiWorktable-V2.2.apk',
      apkMirrors: ['https://gh-proxy.org/', 'javascript:alert(1)', 'https://gh-proxy.org/'],
      apkSha256: 'F'.repeat(64),
      apkSizeBytes: 25000000,
      winUrl: 'https://github.com/doralt233/saki-worktable/releases/download/v2.2/SakiWorktable-Setup-V2.2.exe',
      winSha256: 'bad-hash',
      winSizeBytes: 90000000,
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe('v2.2');
    expect(parsed?.apkMirrors).toEqual(['https://gh-proxy.org/']);
    expect(parsed?.winMirrors).toEqual(['https://gh-proxy.org/']);
    expect(parsed?.apkSha256).toBe('f'.repeat(64));
    expect(parsed?.winSha256).toBeUndefined();
  });

  it('多镜像候选 URL 生成保持自定义优先、去重并始终追加官方直连兜底', () => {
    const apkOrigin = 'https://github.com/doralt233/saki-worktable/releases/download/v2.2/SakiWorktable-V2.2.apk';
    const customUrls = buildApkCandidateUrls(apkOrigin, [
      'https://gh-proxy.org/',
      'https://cdn.example.com/custom.apk',
      'https://gh-proxy.org',
      apkOrigin,
    ]);
    expect(customUrls).toEqual([
      `https://gh-proxy.org/${apkOrigin}`,
      'https://cdn.example.com/custom.apk',
      apkOrigin,
    ]);

    const winOrigin = 'https://github.com/doralt233/saki-worktable/releases/download/v2.2/SakiWorktable-Setup-V2.2.exe';
    const defaultWinUrls = buildWinCandidateUrls(winOrigin);
    expect(defaultWinUrls[0]).toBe(`https://gh-proxy.org/${winOrigin}`);
    expect(defaultWinUrls[defaultWinUrls.length - 1]).toBe(winOrigin);
    expect(getDownloadSourceLabel(defaultWinUrls[0])).toBe('加速线路 (gh-proxy)');
    expect(getDownloadSourceLabel(winOrigin)).toBe('GitHub 官方直连');
  });

  it('auto 与 manual 模式对跳过版本的判定符合规范', () => {
    expect(shouldPromptUpdate('v2.3', 'v2.2', 'v2.3', 'auto')).toBe(false);
    expect(shouldPromptUpdate('v2.4', 'v2.2', 'v2.3', 'auto')).toBe(true);
    expect(shouldPromptUpdate('v2.3', 'v2.2', 'v2.3', 'manual')).toBe(true);
    expect(shouldPromptUpdate('v2.2', 'v2.2', null, 'manual')).toBe(false);
  });

  it('checkGithubUpdate 在离线状态拦截请求且在部分源失败时仍可通过健康实时源命中', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const offline = await checkGithubUpdate({ currentVersion: 'v2.2' });
    expect(offline.status).toBe('error');

    vi.stubGlobal('navigator', { onLine: true });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('edgeone.gh-proxy.org')) {
        return new Response(
          JSON.stringify({
            version: 'v2.3',
            name: '小祥工作表 V2.3',
            apkUrl: 'https://github.com/doralt233/saki-worktable/releases/download/v2.3/SakiWorktable-V2.3.apk',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await checkGithubUpdate({ currentVersion: 'v2.2', timeoutMs: 2000 });
    expect(res.status).toBe('update_available');
    if (res.status === 'update_available') {
      expect(res.release.version).toBe('v2.3');
      expect(res.source).toBe('mirror');
    }
  });

  it('并发竞速时旧缓存源不会覆盖更高版本，且 Wave 1 全失败时回退 Wave 2 API', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const raceMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('gh-proxy.org/') && !url.includes('edgeone.')) {
        return new Response(
          JSON.stringify({ version: 'v2.3.1', name: '小祥工作表 V2.3.1' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('edgeone.gh-proxy.org')) {
        return new Response(
          JSON.stringify({
            version: 'v2.4.1',
            name: '小祥工作表 V2.4.1',
            apkUrl: 'https://github.com/doralt233/saki-worktable/releases/download/v2.4.1/SakiWorktable-V2.4.1.apk',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', raceMock);

    const res1 = await checkGithubUpdate({ currentVersion: 'v2.3.1', timeoutMs: 2000 });
    expect(res1.status).toBe('update_available');
    if (res1.status === 'update_available') {
      expect(res1.release.version).toBe('v2.4.1');
      expect(res1.source).toBe('mirror');
    }

    const fallbackMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.github.com')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v2.4.1',
            name: '小祥工作表 V2.4.1',
            assets: [
              {
                name: 'SakiWorktable-V2.4.1.apk',
                browser_download_url:
                  'https://github.com/doralt233/saki-worktable/releases/download/v2.4.1/SakiWorktable-V2.4.1.apk',
                size: 25000000,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('jsdelivr.net')) {
        return new Response(
          JSON.stringify({ version: 'v2.3.1', name: '小祥工作表 V2.3.1' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Timeout', { status: 504 });
    });
    vi.stubGlobal('fetch', fallbackMock);

    const res2 = await checkGithubUpdate({ currentVersion: 'v2.3.1', timeoutMs: 2000 });
    expect(res2.status).toBe('update_available');
    if (res2.status === 'update_available') {
      expect(res2.release.version).toBe('v2.4.1');
      expect(res2.source).toBe('api');
    }
  });
});
