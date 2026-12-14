import { BUILTIN_FONT_PRESETS } from '@/data/sampleData';
import type { CustomFontMeta, TypographySettings } from '@/types/models';

export const ALLOWED_FONT_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'];
export const MAX_FONT_FILE_BYTES = 40 * 1024 * 1024; // 40 MB

const DB_NAME = 'campus_flow_fonts_v1';
const STORE_NAME = 'fonts';

interface StoredFontRecord {
  id: string;
  buffer: ArrayBuffer;
}

const loadedFontFamilies = new Set<string>();

function openFontDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB 字体持久化'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('无法打开本地字体数据库'));
  });
}

async function saveFontBuffer(id: string, buffer: ArrayBuffer): Promise<void> {
  const db = await openFontDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ id, buffer } as StoredFontRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('写入本地字体数据库失败'));
    });
  } finally {
    db.close();
  }
}

async function readFontBuffer(id: string): Promise<ArrayBuffer | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openFontDb();
  try {
    return await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        const rec = req.result as StoredFontRecord | undefined;
        resolve(rec?.buffer ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('读取字体数据失败'));
    });
  } finally {
    db.close();
  }
}

export async function deleteCustomFontBinary(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openFontDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore cleanup errors
  }
}

export async function registerFontFace(
  family: string,
  buffer: ArrayBuffer
): Promise<boolean> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  if (loadedFontFamilies.has(family)) {
    return true;
  }
  const face = new FontFace(family, buffer.slice(0));
  const loaded = await face.load();
  document.fonts.add(loaded);
  loadedFontFamilies.add(family);
  return true;
}

function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return '';
  return fileName.slice(dot).toLowerCase();
}

function deriveFontDisplayName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  return base.trim() || '自定义字体';
}

export async function importCustomFontFile(file: File): Promise<CustomFontMeta> {
  if (!file || file.size === 0) {
    throw new Error('所选字体文件为空，请重新选择');
  }
  if (file.size > MAX_FONT_FILE_BYTES) {
    throw new Error('字体文件不能超过 40 MB');
  }

  const ext = getFileExtension(file.name);
  if (ext && !ALLOWED_FONT_EXTENSIONS.includes(ext)) {
    throw new Error('仅支持 .ttf、.otf、.woff、.woff2 格式的字体文件');
  }

  const buffer = await file.arrayBuffer();
  const id = `cf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const family = `CustomFont_${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  try {
    await registerFontFace(family, buffer);
  } catch {
    throw new Error(
      '字体文件解析失败，请确认文件未损坏且为标准 TTF / OTF / WOFF / WOFF2 字体'
    );
  }

  await saveFontBuffer(id, buffer);

  return {
    id,
    name: deriveFontDisplayName(file.name),
    family,
    fileName: file.name,
    mimeType: file.type || 'font/ttf',
    sizeBytes: file.size,
    addedAt: new Date().toISOString(),
  };
}

export async function restoreStoredCustomFonts(
  metas: CustomFontMeta[]
): Promise<void> {
  if (!metas || metas.length === 0) return;
  for (const meta of metas) {
    if (loadedFontFamilies.has(meta.family)) continue;
    try {
      const buffer = await readFontBuffer(meta.id);
      if (buffer) {
        await registerFontFace(meta.family, buffer);
      }
    } catch {
      // Ignore missing or unreadable font entry
    }
  }
}

export function resolveCssFontFamily(typography: TypographySettings): string {
  const systemFallback = BUILTIN_FONT_PRESETS[0].stack;
  const custom = typography.customFonts.find(
    (f) => f.id === typography.fontFamilyId
  );
  if (custom) {
    return `'${custom.family}', ${systemFallback}`;
  }
  const preset = BUILTIN_FONT_PRESETS.find(
    (p) => p.id === typography.fontFamilyId
  );
  return preset ? preset.stack : systemFallback;
}
