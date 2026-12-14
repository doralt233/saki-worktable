import {
  isNativeOcrAvailable,
  recognizeImageOcr,
} from '@/services/nativeBridge';
import {
  normalizeEntriesToModels,
  parseScheduleHtml,
  parseScheduleText,
  type ParseResult,
} from '@/utils/scheduleParser';
import {
  buildCellSpriteSheetsFromCanvas,
  detectMainTableGrid,
  detectColoredWeekGrid,
  normalizeOcrText,
  reconstructHtmlFromOcrCells,
  type SpriteCellPlacement,
} from '@/utils/tableImageSegmenter';

export interface PdfTextFragment {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPageItems {
  pageIndex: number;
  width: number;
  height: number;
  items: PdfTextFragment[];
}

export interface LongImageSlicePlan {
  y: number;
  height: number;
}

export interface SlicedOcrItemInput {
  sliceY: number;
  sliceHeight: number;
  items: PdfTextFragment[];
}

/**
 * Splits tall long-screenshot dimensions into overlapping vertical slices for higher OCR recall.
 */
export function planLongImageSlices(
  imgWidth: number,
  imgHeight: number,
  maxSliceHeight = 1600,
  overlap = 160
): LongImageSlicePlan[] {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const isLongImage = safeH > 2000 || (safeH > 1500 && safeH / safeW > 1.6);
  if (!isLongImage) {
    return [{ y: 0, height: safeH }];
  }

  const sliceMax = Math.max(320, maxSliceHeight);
  const safeOverlap = Math.max(0, Math.min(overlap, Math.floor(sliceMax / 3)));
  const step = Math.max(160, sliceMax - safeOverlap);
  const minTrailingHeight = Math.min(sliceMax, Math.max(320, safeOverlap + 160));
  const plans: LongImageSlicePlan[] = [];

  let y = 0;
  while (y < safeH) {
    const remaining = safeH - y;
    if (remaining <= sliceMax) {
      if (plans.length > 0 && remaining < minTrailingHeight) {
        const adjustedY = Math.max(0, safeH - Math.min(sliceMax, 480));
        plans.push({ y: adjustedY, height: safeH - adjustedY });
      } else {
        plans.push({ y, height: remaining });
      }
      break;
    }
    plans.push({ y, height: sliceMax });
    y += step;
  }
  return plans;
}

/**
 * Merges OCR fragments from overlapping vertical slices into global bottom-up PDF coordinates.
 */
export function mergeSlicedOcrItems(
  slices: SlicedOcrItemInput[],
  totalHeight: number,
  overlap = 160
): PdfTextFragment[] {
  const merged: PdfTextFragment[] = [];
  const dxThresh = 28;
  const dyThresh = Math.max(24, Math.min(36, Math.round(overlap * 0.2)));

  for (const slice of slices) {
    for (const item of slice.items) {
      const normalized = normalizeOcrText(item.str);
      if (!normalized.trim()) continue;
      const localTopY = slice.sliceHeight - item.y;
      const globalTopY = slice.sliceY + localTopY;
      const globalY = totalHeight - globalTopY;

      const compactCur = normalized.replace(/\s+/g, '');
      const duplicateIdx = merged.findIndex((existing) => {
        if (Math.abs(existing.x - item.x) > dxThresh) return false;
        if (Math.abs(existing.y - globalY) > dyThresh) return false;
        const compactExisting = existing.str.replace(/\s+/g, '');
        if (!compactCur || !compactExisting) return false;
        return (
          compactExisting === compactCur ||
          (compactCur.length >= 2 && compactExisting.includes(compactCur)) ||
          (compactExisting.length >= 2 && compactCur.includes(compactExisting))
        );
      });

      if (duplicateIdx >= 0) {
        if (normalized.length > merged[duplicateIdx].str.length) {
          merged[duplicateIdx] = {
            ...item,
            str: normalized,
            y: globalY,
          };
        }
        continue;
      }

      merged.push({
        ...item,
        str: normalized,
        y: globalY,
      });
    }
  }
  return merged;
}

function findSafeVerticalCutY(
  ctx: CanvasRenderingContext2D,
  width: number,
  targetY: number,
  minY: number,
  maxY: number
): number {
  const clampedMin = Math.max(0, Math.min(maxY, Math.round(minY)));
  const clampedMax = Math.max(clampedMin, Math.round(maxY));
  if (clampedMax <= clampedMin || width <= 0) return Math.round(targetY);

  try {
    const bandH = clampedMax - clampedMin + 1;
    const data = ctx.getImageData(0, clampedMin, width, bandH).data;
    const xStep = Math.max(1, Math.floor(width / 160));
    let bestY = Math.round(targetY);
    let bestScore = -Infinity;

    for (let dy = 0; dy < bandH; dy += 2) {
      let lumSum = 0;
      let darkCount = 0;
      let samples = 0;
      const rowOffset = dy * width * 4;
      for (let x = 0; x < width; x += xStep) {
        const idx = rowOffset + x * 4;
        const lum =
          data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
        lumSum += lum;
        if (lum < 190) darkCount++;
        samples++;
      }
      if (samples === 0) continue;
      const meanLum = lumSum / samples;
      const darkRatio = darkCount / samples;
      const score = meanLum - darkRatio * 220;
      if (score > bestScore) {
        bestScore = score;
        bestY = clampedMin + dy;
      }
    }
    return bestY;
  } catch {
    return Math.round(targetY);
  }
}

function ocrLinesToPageFragments(
  lines: Array<{
    text: string;
    words?: Array<{ text: string; x: number; y: number; width: number; height: number }>;
  }>,
  canvasWidth: number,
  canvasHeight: number
): PdfTextFragment[] {
  const pageItems: PdfTextFragment[] = [];
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (line.words && line.words.length > 0) {
      for (const w of line.words) {
        pageItems.push({
          str: normalizeOcrText(w.text),
          x: w.x,
          y: canvasHeight - w.y,
          width: w.width,
          height: w.height,
        });
      }
    } else if (line.text.trim()) {
      pageItems.push({
        str: normalizeOcrText(line.text),
        x: 20,
        y: canvasHeight - lineIdx * 24,
        width: canvasWidth * 0.6,
        height: 18,
      });
    }
  }
  return pageItems;
}

function buildLineClusteredTextFromOcrPages(pages: PdfPageItems[]): string {
  const allLines: string[] = [];
  const sortedPages = [...pages].sort((a, b) => a.pageIndex - b.pageIndex);
  for (const page of sortedPages) {
    const items = page.items
      .filter((item) => item.str.trim().length > 0)
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: Array<{ y: number; items: PdfTextFragment[] }> = [];
    for (const item of items) {
      const tol = Math.max(10, Math.round((item.height || 16) * 0.65));
      let matchedRow = rows.find((r) => Math.abs(r.y - item.y) <= tol);
      if (!matchedRow) {
        matchedRow = { y: item.y, items: [] };
        rows.push(matchedRow);
      }
      matchedRow.items.push(item);
    }
    rows.sort((a, b) => b.y - a.y);
    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x);
      const lineText = row.items
        .map((it) => it.str.trim())
        .filter(Boolean)
        .join(' ');
      if (lineText) allLines.push(lineText);
    }
  }
  return allLines.join('\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseDayNumber(text: string): number | null {
  const t = text.replace(/\s+/g, '');
  if (/^(?:星期一|周一|Mon(?:day)?)$/i.test(t)) return 1;
  if (/^(?:星期二|周二|Tue(?:sday)?)$/i.test(t)) return 2;
  if (/^(?:星期三|周三|Wed(?:nesday)?)$/i.test(t)) return 3;
  if (/^(?:星期四|周四|Thu(?:rsday)?)$/i.test(t)) return 4;
  if (/^(?:星期五|周五|Fri(?:day)?)$/i.test(t)) return 5;
  if (/^(?:星期六|周六|Sat(?:urday)?)$/i.test(t)) return 6;
  if (/^(?:星期日|星期天|周日|周天|Sun(?:day)?)$/i.test(t)) return 7;
  return null;
}

function parseSlotRangeText(text: string): string | null {
  const withoutClocks = text
    .replace(/\(\s*\d{1,2}:\d{2}\s*[-~～至到—–]\s*\d{1,2}:\d{2}\s*\)/g, '')
    .replace(/\d{1,2}:\d{2}\s*[-~～至到—–]\s*\d{1,2}:\d{2}/g, '');
  const t = withoutClocks.replace(/\s+/g, '');
  if (
    /^(?:第?\d{1,2}\s*[-~～到]\s*\d{1,2}\s*节?|第?\d{1,2}节?|\d{1,2}-\d{1,2})$/.test(
      t
    )
  ) {
    return text.replace(/\s+/g, ' ').trim();
  }
  if (/^第?[一二三四五六七八九十]{1,3}节$/.test(t)) {
    return text.replace(/\s+/g, ' ').trim();
  }
  return null;
}

function clusterItemsIntoVisualLines(
  items: PdfTextFragment[],
  yTolerance = 4.2
): Array<{ y: number; items: PdfTextFragment[] }> {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Array<{ y: number; items: PdfTextFragment[] }> = [];
  for (const item of sorted) {
    const existing = lines.find((l) => Math.abs(l.y - item.y) <= yTolerance);
    if (existing) {
      existing.items.push(item);
      existing.y =
        existing.items.reduce((s, x) => s + x.y, 0) / existing.items.length;
    } else {
      lines.push({ y: item.y, items: [item] });
    }
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
  }
  lines.sort((a, b) => b.y - a.y);
  return lines;
}

function joinLineSegments(items: PdfTextFragment[], spaceGap = 2.5): string {
  if (items.length === 0) return '';
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let out = sorted[0].str.trim();
  let prevEnd = sorted[0].x + sorted[0].width;
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const gap = cur.x - prevEnd;
    const text = cur.str.trim();
    if (!text) continue;
    if (gap > spaceGap && out && !out.endsWith(' ') && !text.startsWith(' ')) {
      out += ' ';
    }
    out += text;
    prevEnd = Math.max(prevEnd, cur.x + cur.width);
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Strategy 1: 2D Grid Timetable PDF reconstruction (horizontal weekday headers + left slot labels).
 */
function tryReconstructGridPdf(pages: PdfPageItems[]): ParseResult | null {
  const allRowsHtml: string[] = [];
  let matchedPages = 0;

  for (const page of pages) {
    const lines = clusterItemsIntoVisualLines(page.items, 6);
    let headerLineIdx = -1;
    let dayCols: Array<{ day: number; label: string; x: number; left: number; right: number }> = [];

    for (let i = 0; i < lines.length; i++) {
      const cols: Array<{ day: number; label: string; x: number }> = [];
      for (const item of lines[i].items) {
        const day = parseDayNumber(item.str);
        if (day !== null && !cols.some((c) => c.day === day)) {
          cols.push({
            day,
            label: item.str.trim(),
            x: item.x + item.width / 2,
          });
        }
      }
      if (cols.length >= 4) {
        cols.sort((a, b) => a.x - b.x);
        dayCols = cols.map((col, idx) => {
          const prevX = idx > 0 ? cols[idx - 1].x : col.x - 90;
          const nextX =
            idx + 1 < cols.length ? cols[idx + 1].x : page.width || col.x + 120;
          return {
            ...col,
            left: idx === 0 ? col.x - (nextX - col.x) / 2 : (prevX + col.x) / 2,
            right:
              idx + 1 === cols.length
                ? Math.max(col.x + 120, page.width)
                : (col.x + nextX) / 2,
          };
        });
        headerLineIdx = i;
        break;
      }
    }

    if (headerLineIdx < 0 || dayCols.length < 4) continue;

    const headerY = lines[headerLineIdx].y;
    const firstDayLeft = dayCols[0].left;
    const bodyItems = page.items.filter(
      (it) => it.y < headerY - 6 && !/^第\s*\d+\s*页/.test(it.str.trim())
    );

    // Find left-axis slot anchors (x < firstDayLeft)
    const leftItems = clusterItemsIntoVisualLines(
      bodyItems.filter((it) => it.x + it.width / 2 < firstDayLeft),
      6
    );
    const slotRows: Array<{ label: string; y: number; top: number; bottom: number }> = [];
    for (const l of leftItems) {
      const txt = joinLineSegments(l.items);
      const slotTxt = parseSlotRangeText(txt);
      if (slotTxt) {
        slotRows.push({ label: slotTxt, y: l.y, top: l.y + 30, bottom: l.y - 30 });
      }
    }

    if (slotRows.length === 0) continue;
    slotRows.sort((a, b) => b.y - a.y);
    for (let r = 0; r < slotRows.length; r++) {
      slotRows[r].top = r === 0 ? headerY - 4 : (slotRows[r - 1].y + slotRows[r].y) / 2;
      slotRows[r].bottom =
        r + 1 < slotRows.length
          ? (slotRows[r].y + slotRows[r + 1].y) / 2
          : -100;
    }

    matchedPages++;
    if (allRowsHtml.length === 0) {
      allRowsHtml.push(
        `<tr><th>节次</th>${dayCols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr>`
      );
    }

    const cellItems = bodyItems.filter((it) => it.x + it.width / 2 >= firstDayLeft);
    for (const row of slotRows) {
      const rowCellsHtml = dayCols.map((col) => {
        const itemsInCell = cellItems.filter((it) => {
          const cx = it.x + it.width / 2;
          return (
            cx >= col.left &&
            cx < col.right &&
            it.y <= row.top &&
            it.y > row.bottom
          );
        });
        if (itemsInCell.length === 0) return '<td></td>';

        // Check if cell contains side-by-side dual courses separated by a wide X gap around cell center
        const colMidX = (col.left + col.right) / 2;
        const leftSide = itemsInCell.filter((it) => it.x + it.width / 2 < colMidX - 4);
        const rightSide = itemsInCell.filter((it) => it.x + it.width / 2 >= colMidX + 4);
        const colWidth = col.right - col.left;
        const leftMaxX = leftSide.reduce((m, it) => Math.max(m, it.x + it.width), -Infinity);
        const rightMinX = rightSide.reduce((m, it) => Math.min(m, it.x), Infinity);

        if (
          leftSide.length >= 2 &&
          rightSide.length >= 2 &&
          rightMinX - leftMaxX > Math.max(8, colWidth * 0.08)
        ) {
          const leftHtml = clusterItemsIntoVisualLines(leftSide, 4.5)
            .map((sl) => escapeHtml(joinLineSegments(sl.items)))
            .join('<br>');
          const rightHtml = clusterItemsIntoVisualLines(rightSide, 4.5)
            .map((sl) => escapeHtml(joinLineSegments(sl.items)))
            .join('<br>');
          return `<td><div class="course-item">${leftHtml}</div><div class="course-item">${rightHtml}</div></td>`;
        }

        const subLines = clusterItemsIntoVisualLines(itemsInCell, 4.5).map((sl) =>
          escapeHtml(joinLineSegments(sl.items))
        );
        return `<td>${subLines.join('<br>')}</td>`;
      });
      allRowsHtml.push(`<tr><td>${escapeHtml(row.label)}</td>${rowCellsHtml.join('')}</tr>`);
    }
  }

  if (matchedPages === 0 || allRowsHtml.length <= 1) return null;
  const html = `<table>${allRowsHtml.join('\n')}</table>`;
  const parsed = parseScheduleHtml(html);
  return parsed.entries.length > 0 ? parsed : null;
}

/**
 * Strategy 2: Vertical List PDF reconstruction (e.g. Zhengfang "列表" PDF: 星期 | 节次 | 课表信息),
 * preserving day & slot context across multi-page breaks.
 */
function tryReconstructVerticalListPdf(pages: PdfPageItems[]): ParseResult | null {
  let dayMaxX: number | null = null;
  let slotMaxX: number | null = null;
  let headerYByPage = new Map<number, number>();

  for (const page of pages) {
    const lines = clusterItemsIntoVisualLines(page.items, 6);
    for (const line of lines) {
      const dayToken = line.items.find((it) => /^星期$/.test(it.str.trim()));
      const slotToken = line.items.find((it) => /^节\s*次$/.test(it.str.trim()));
      const infoToken = line.items.find((it) =>
        /课表信息|课程信息|课程明细/.test(it.str.trim())
      );
      if (dayToken && infoToken) {
        const dayCenter = dayToken.x + dayToken.width / 2;
        const infoLeft = infoToken.x;
        if (slotToken) {
          const slotCenter = slotToken.x + slotToken.width / 2;
          dayMaxX = (dayCenter + slotCenter) / 2;
          slotMaxX = Math.min(infoLeft - 8, slotCenter + (slotCenter - dayMaxX) + 8);
        } else {
          dayMaxX = (dayCenter + infoLeft) / 2;
          slotMaxX = dayMaxX;
        }
        headerYByPage.set(page.pageIndex, line.y);
        break;
      }
    }
    if (dayMaxX !== null) break;
  }

  if (dayMaxX === null || slotMaxX === null) return null;

  const htmlRows: string[] = [
    '<tr><th>星期</th><th>节次</th><th>课表信息</th></tr>',
  ];

  let currentDay = '星期一';
  let currentSlot = '1-2';
  let bufferedInfoLines: string[] = [];

  const flushEntry = () => {
    if (bufferedInfoLines.length === 0) return;
    const htmlContent = bufferedInfoLines.map(escapeHtml).join('<br>');
    htmlRows.push(
      `<tr><td>${escapeHtml(currentDay)}</td><td>${escapeHtml(currentSlot)}</td><td>${htmlContent}</td></tr>`
    );
    bufferedInfoLines = [];
  };

  for (const page of pages) {
    const pageHeaderY = headerYByPage.get(page.pageIndex);
    const filtered = page.items.filter((it) => {
      const t = it.str.trim();
      if (!t) return false;
      if (pageHeaderY !== undefined && it.y >= pageHeaderY - 4) return false;
      if (/^(?:第\s*\d+\s*页|共\s*\d+\s*页|\d+\s*\/\s*\d+)$/.test(t)) return false;
      return true;
    });

    const lines = clusterItemsIntoVisualLines(filtered, 4.5);

    // Collect right-column info lines, left-column day anchors, and middle-column slot anchors
    const dayAnchors: Array<{ y: number; text: string }> = [];
    const slotAnchors: Array<{ y: number; text: string }> = [];
    const infoLines: Array<{ y: number; text: string }> = [];

    for (const line of lines) {
      const leftDayItems = line.items.filter((it) => it.x + it.width / 2 < dayMaxX!);
      const midSlotItems = line.items.filter(
        (it) =>
          it.x + it.width / 2 >= dayMaxX! && it.x + it.width / 2 < slotMaxX!
      );
      const rightInfoItems = line.items.filter((it) => it.x + it.width / 2 >= slotMaxX!);

      const dayText = joinLineSegments(leftDayItems);
      const slotText = joinLineSegments(midSlotItems);
      const infoText = joinLineSegments(rightInfoItems);

      if (dayText && parseDayNumber(dayText)) {
        dayAnchors.push({ y: line.y, text: dayText });
      }
      if (slotText && parseSlotRangeText(slotText)) {
        slotAnchors.push({ y: line.y, text: slotText });
      }
      if (infoText) {
        infoLines.push({ y: line.y, text: infoText });
      }
    }

    if (infoLines.length === 0) continue;

    // Group right-column lines into visual blocks separated by larger vertical gaps (> 20pt)
    const blocks: Array<{
      topY: number;
      bottomY: number;
      lines: string[];
      day?: string;
      slot?: string;
    }> = [];

    for (const il of infoLines) {
      const prev = blocks[blocks.length - 1];
      if (!prev || prev.bottomY - il.y > 20) {
        blocks.push({ topY: il.y, bottomY: il.y, lines: [il.text] });
      } else {
        prev.bottomY = il.y;
        prev.lines.push(il.text);
      }
    }

    const assignAnchorToBlock = (
      anchorY: number,
      minBlockIdx: number
    ): number => {
      let bestIdx = minBlockIdx;
      let bestDist = Infinity;
      for (let i = minBlockIdx; i < blocks.length; i++) {
        const b = blocks[i];
        const dist =
          anchorY <= b.topY + 10 && anchorY >= b.bottomY - 10
            ? 0
            : Math.min(Math.abs(anchorY - b.topY), Math.abs(anchorY - b.bottomY));
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    let lastDayBlockIdx = 0;
    for (const da of dayAnchors) {
      const idx = assignAnchorToBlock(da.y, lastDayBlockIdx);
      if (!blocks[idx].day) {
        blocks[idx].day = da.text;
      }
      lastDayBlockIdx = idx;
    }

    let lastSlotBlockIdx = 0;
    for (const sa of slotAnchors) {
      const idx = assignAnchorToBlock(sa.y, lastSlotBlockIdx);
      if (!blocks[idx].slot) {
        blocks[idx].slot = sa.text;
      }
      lastSlotBlockIdx = idx;
    }

    for (const b of blocks) {
      if (b.day || b.slot) {
        flushEntry();
        if (b.day) currentDay = b.day;
        if (b.slot) currentSlot = b.slot;
      }
      bufferedInfoLines.push(...b.lines);
    }
  }
  flushEntry();

  if (htmlRows.length <= 1) return null;
  const parsed = parseScheduleHtml(`<table>${htmlRows.join('\n')}</table>`);
  return parsed.entries.length > 0 ? parsed : null;
}

/**
 * Strategy 3: Generic tabular / plain-text fallback reconstruction for flat PDFs.
 */
function tryReconstructTextOrFlatPdf(pages: PdfPageItems[]): ParseResult {
  const flatTableRows: string[] = [];
  const plainLines: string[] = [];

  for (const page of pages) {
    const lines = clusterItemsIntoVisualLines(page.items, 4.2);
    for (const line of lines) {
      if (line.items.length === 0) continue;
      // Split columns where horizontal gap exceeds 14pt
      const cols: string[] = [];
      let curColItems: PdfTextFragment[] = [line.items[0]];
      let prevEnd = line.items[0].x + line.items[0].width;

      for (let i = 1; i < line.items.length; i++) {
        const it = line.items[i];
        if (it.x - prevEnd > 14) {
          cols.push(joinLineSegments(curColItems));
          curColItems = [it];
        } else {
          curColItems.push(it);
        }
        prevEnd = Math.max(prevEnd, it.x + it.width);
      }
      cols.push(joinLineSegments(curColItems));
      const nonEmptyCols = cols.map((c) => c.trim()).filter(Boolean);
      if (nonEmptyCols.length > 0) {
        plainLines.push(nonEmptyCols.join(' '));
        if (nonEmptyCols.length >= 2) {
          flatTableRows.push(
            `<tr>${nonEmptyCols.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`
          );
        }
      }
    }
  }

  const candidates: ParseResult[] = [];
  if (flatTableRows.length >= 2) {
    const tblRes = parseScheduleHtml(`<table>${flatTableRows.join('\n')}</table>`);
    if (tblRes.entries.length > 0) candidates.push(tblRes);
  }
  if (plainLines.length > 0) {
    const txtRes = parseScheduleText(plainLines.join('\n'));
    if (txtRes.entries.length > 0) candidates.push(txtRes);
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.entries.length - a.entries.length);
    return candidates[0];
  }

  return {
    courses: [],
    schedules: [],
    entries: [],
    warnings: ['未能从 PDF 文本中识别出有效的课程排课记录，请尝试使用教务内置浏览器直接抓取'],
    strategyUsed: 'empty',
  };
}

/**
 * Reconstructs structured CampusFlow timetable models from extracted PDF page text coordinates.
 */
export function reconstructScheduleFromPdfPages(pages: PdfPageItems[]): ParseResult {
  if (!pages || pages.length === 0) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: ['PDF 文件为空或未包含可解析页面'],
      strategyUsed: 'empty',
    };
  }

  const totalChars = pages.reduce(
    (sum, p) => sum + p.items.reduce((s, it) => s + it.str.trim().length, 0),
    0
  );
  if (totalChars < 10) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: [
        '未在 PDF 中提取到可选中文字（可能是纯图片扫描版 PDF），请使用教务系统导出的原版 PDF 或通过内置浏览器直接导入',
      ],
      strategyUsed: 'empty',
    };
  }

  const gridRes = tryReconstructGridPdf(pages);
  if (gridRes && gridRes.entries.length > 0) {
    return {
      ...gridRes,
      strategyUsed: 'pdf',
      warnings: [
        `已从 ${pages.length} 页网格 PDF 离线重构并识别课表，请在下方核对节次与周次。`,
        ...gridRes.warnings,
      ],
    };
  }

  const listRes = tryReconstructVerticalListPdf(pages);
  if (listRes && listRes.entries.length > 0) {
    return {
      ...listRes,
      strategyUsed: 'pdf',
      warnings: [
        `已从 ${pages.length} 页列表 PDF 离线重构并识别课表，请在下方核对节次与周次。`,
        ...listRes.warnings,
      ],
    };
  }

  const fallbackRes = tryReconstructTextOrFlatPdf(pages);
  if (fallbackRes.entries.length > 0) {
    return {
      ...fallbackRes,
      strategyUsed: 'pdf',
      warnings: [
        `已从 ${pages.length} 页 PDF 离线识别课表，请在下方核对节次与周次。`,
        ...fallbackRes.warnings,
      ],
    };
  }

  return fallbackRes;
}

async function tryExtractHighResEmbeddedImageCanvas(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  OPS: any
): Promise<HTMLCanvasElement | null> {
  try {
    const opList = await page.getOperatorList();
    const imgNames: string[] = [];
    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintImageXObjectRepeat
      ) {
        const name = opList.argsArray[i]?.[0];
        if (typeof name === 'string' && !imgNames.includes(name)) {
          imgNames.push(name);
        }
      }
    }
    if (imgNames.length === 0 || imgNames.length > 3) return null;

    // Trigger decoding by rendering a tiny proxy viewport if objs doesn't yet have the decoded object
    const probeVp = page.getViewport({ scale: 0.3 });
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = Math.max(16, Math.round(probeVp.width));
    probeCanvas.height = Math.max(16, Math.round(probeVp.height));
    const probeCtx = probeCanvas.getContext('2d');
    if (probeCtx) {
      await page.render({ canvasContext: probeCtx, viewport: probeVp }).promise;
    }

    let bestCanvas: HTMLCanvasElement | null = null;
    let bestArea = 0;

    for (const imgName of imgNames) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const imgObj: any = await new Promise((resolve) => {
        try {
          if (page.objs.has(imgName)) {
            resolve(page.objs.get(imgName));
          } else {
            page.objs.get(imgName, (val: unknown) => resolve(val));
          }
        } catch {
          resolve(null);
        }
      });

      if (!imgObj) continue;
      const w = Number(imgObj.width || 0);
      const h = Number(imgObj.height || 0);
      if (w < 800 || h < 320 || w * h <= bestArea) continue;

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;

      if (imgObj.bitmap) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(imgObj.bitmap, 0, 0, w, h);
        bestCanvas = canvas;
        bestArea = w * h;
      } else if (imgObj.data) {
        const data = imgObj.data as Uint8ClampedArray | Uint8Array;
        const rgba = new Uint8ClampedArray(w * h * 4);
        if (data.length === w * h * 4) {
          rgba.set(data);
        } else if (data.length === w * h * 3) {
          for (let p = 0, s = 0; p < rgba.length; p += 4, s += 3) {
            rgba[p] = data[s];
            rgba[p + 1] = data[s + 1];
            rgba[p + 2] = data[s + 2];
            rgba[p + 3] = 255;
          }
        } else if (data.length === w * h) {
          for (let p = 0, s = 0; p < rgba.length; p += 4, s++) {
            const v = data[s];
            rgba[p] = v;
            rgba[p + 1] = v;
            rgba[p + 2] = v;
            rgba[p + 3] = 255;
          }
        } else {
          continue;
        }
        ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
        bestCanvas = canvas;
        bestArea = w * h;
      }
    }

    return bestCanvas;
  } catch {
    return null;
  }
}

async function renderPdfPageToCanvas(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  OPS: any
): Promise<HTMLCanvasElement | null> {
  const embedded = await tryExtractHighResEmbeddedImageCanvas(page, OPS);
  if (embedded) return embedded;

  const baseVp = page.getViewport({ scale: 1 });
  const scale = Math.min(4.2, Math.max(2.2, 2600 / Math.max(400, baseVp.width)));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return canvas;
}

async function parseCanvasesWithOfflineOcr(
  canvases: HTMLCanvasElement[],
  onProgress?: (message: string) => void
): Promise<ParseResult> {
  if (!isNativeOcrAvailable()) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: [
        '检测到该文件为图片型/扫描版课表，当前网页预览模式无本地离线 OCR 引擎；请在 Windows 桌面端或 Android 手机端「小祥工作表」中导入，即可全自动离线识别。',
      ],
      strategyUsed: 'empty',
    };
  }

  const allEntries: ParseResult['entries'] = [];
  const allTimeSlots = new Map<number, NonNullable<ParseResult['extractedTimeSlots']>[number]>();
  const collectedWarnings: string[] = [];
  const fallbackOcrPages: PdfPageItems[] = [];
  let ocrFailureMsg = '';

  for (let pageIdx = 0; pageIdx < canvases.length; pageIdx++) {
    const canvas = canvases[pageIdx];
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) continue;

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const grid = detectMainTableGrid(imgData.data, canvas.width, canvas.height);

    if (grid.hasGrid) {
      onProgress?.(
        `正在切分第 ${pageIdx + 1}/${canvases.length} 页课表单元格并调用本地 OCR...`
      );
      const sheets = buildCellSpriteSheetsFromCanvas(canvas, grid.cells);
      const sheetResults: Array<{
        sheetIndex: number;
        lines: Awaited<ReturnType<typeof recognizeImageOcr>>['lines'];
      }> = [];
      const allPlacements: SpriteCellPlacement[] = [];

      for (const sheet of sheets) {
        allPlacements.push(...sheet.placements);
        const ocrRes = await recognizeImageOcr(sheet.dataUrl);
        if (!ocrRes.ok) {
          ocrFailureMsg = ocrRes.error || ocrFailureMsg;
        }
        sheetResults.push({ sheetIndex: sheet.sheetIndex, lines: ocrRes.lines });
      }

      const tableHtml = reconstructHtmlFromOcrCells(
        grid,
        sheetResults,
        allPlacements
      );
      if (tableHtml) {
        const parsed = parseScheduleHtml(tableHtml);
        if (parsed.entries.length > 0) {
          allEntries.push(...parsed.entries);
          for (const ts of parsed.extractedTimeSlots || []) {
            if (!allTimeSlots.has(ts.index)) allTimeSlots.set(ts.index, ts);
          }
          collectedWarnings.push(...parsed.warnings);
          continue;
        }
      }
    }

    // Path B: Borderless / list layout / tall screenshot -> slice if long image, then OCR into PdfPageItems
    const slicePlans = planLongImageSlices(canvas.width, canvas.height);
    let pageItems: PdfTextFragment[] = [];

    if (slicePlans.length > 1) {
      const srcCtx = canvas.getContext('2d', { willReadFrequently: true });
      const sliceOutputs: SlicedOcrItemInput[] = [];
      let prevEndY = 0;

      for (let idx = 0; idx < slicePlans.length; idx++) {
        const plan = slicePlans[idx];
        onProgress?.(
          `正在分段识别长图课表（第 ${idx + 1}/${slicePlans.length} 段）...`
        );

        let sliceStartY = plan.y;
        let sliceEndY = Math.min(canvas.height, plan.y + plan.height);
        if (srcCtx) {
          if (idx > 0) {
            const minStart = Math.max(0, plan.y - 56);
            const maxStart = Math.min(
              canvas.height - 160,
              Math.max(minStart, Math.min(plan.y + 56, prevEndY - 48))
            );
            sliceStartY = findSafeVerticalCutY(
              srcCtx,
              canvas.width,
              plan.y,
              minStart,
              maxStart
            );
          }
          if (idx < slicePlans.length - 1) {
            const minEnd = Math.max(sliceStartY + 160, sliceEndY - 56);
            const maxEnd = Math.min(canvas.height, sliceEndY + 56);
            sliceEndY = findSafeVerticalCutY(
              srcCtx,
              canvas.width,
              sliceEndY,
              minEnd,
              maxEnd
            );
          }
        }
        prevEndY = sliceEndY;

        const actualH = Math.max(1, sliceEndY - sliceStartY);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = actualH;
        const sliceCtx = sliceCanvas.getContext('2d');
        if (!sliceCtx) continue;
        sliceCtx.fillStyle = '#FFFFFF';
        sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        sliceCtx.drawImage(
          canvas,
          0,
          sliceStartY,
          canvas.width,
          actualH,
          0,
          0,
          canvas.width,
          actualH
        );

        const ocrRes = await recognizeImageOcr(
          sliceCanvas.toDataURL('image/png')
        );
        if (!ocrRes.ok) {
          ocrFailureMsg = ocrRes.error || ocrFailureMsg;
          continue;
        }
        sliceOutputs.push({
          sliceY: sliceStartY,
          sliceHeight: actualH,
          items: ocrLinesToPageFragments(
            ocrRes.lines,
            sliceCanvas.width,
            actualH
          ),
        });
      }

      if (sliceOutputs.length > 0) {
        pageItems = mergeSlicedOcrItems(sliceOutputs, canvas.height);
      }
    } else {
      onProgress?.(
        `正在对第 ${pageIdx + 1}/${canvases.length} 页执行本地离线文字识别...`
      );
      const ocrRes = await recognizeImageOcr(canvas.toDataURL('image/png'));
      if (!ocrRes.ok) {
        ocrFailureMsg = ocrRes.error || ocrFailureMsg;
        continue;
      }
      pageItems = ocrLinesToPageFragments(
        ocrRes.lines,
        canvas.width,
        canvas.height
      );
    }

    if (pageItems.length > 0) {
      fallbackOcrPages.push({
        pageIndex: pageIdx,
        width: canvas.width,
        height: canvas.height,
        items: pageItems,
      });
    }
  }

  if (allEntries.length > 0) {
    const normalized = normalizeEntriesToModels(
      allEntries,
      collectedWarnings,
      'pdf_ocr',
      allTimeSlots.size > 0
        ? Array.from(allTimeSlots.values()).sort((a, b) => a.index - b.index)
        : undefined
    );
    return {
      ...normalized,
      warnings: [
        `已通过本地离线表格结构还原 + OCR 识别完成（共提取 ${normalized.schedules.length} 门次课程${allTimeSlots.size > 0 ? `，${allTimeSlots.size} 个作息时段` : ''}），请在下方核对教师与周次。`,
        ...normalized.warnings,
      ],
    };
  }

  if (fallbackOcrPages.length > 0) {
    const ocrPdfRes = reconstructScheduleFromPdfPages(fallbackOcrPages);
    if (ocrPdfRes.entries.length > 0) {
      return {
        ...ocrPdfRes,
        strategyUsed: 'pdf_ocr',
        warnings: [
          `已通过本地离线 OCR 识别 ${fallbackOcrPages.length} 页课表图像，请在下方核对信息。`,
          ...ocrPdfRes.warnings,
        ],
      };
    }

    const clusteredText = buildLineClusteredTextFromOcrPages(fallbackOcrPages);
    if (clusteredText.trim()) {
      const textFallback = parseScheduleText(clusteredText);
      if (textFallback.entries.length > 0) {
        return {
          ...textFallback,
          strategyUsed: 'pdf_ocr',
          warnings: [
            `已通过长图/列表文本行聚类 OCR 识别出 ${textFallback.entries.length} 条课程记录，请在下方核对节次与周次。`,
            ...textFallback.warnings,
          ],
        };
      }
    }
  }

  return {
    courses: [],
    schedules: [],
    entries: [],
    warnings: [
      ocrFailureMsg
        ? `离线 OCR 识别未成功（${ocrFailureMsg}），请尝试提高截图清晰度或使用内置浏览器导入。`
        : '未能从图片/PDF 中识别出可导入的课表排课信息，请确认图像包含完整课表内容。',
    ],
    strategyUsed: 'empty',
  };
}

async function loadPdfDocument(file: File) {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({
    data: buffer,
    useSystemFonts: true,
  }).promise;
  return { pdf, OPS: pdfjsLib.OPS };
}

async function loadImageFileToCanvas(
  file: File,
  maxWidth = 1600,
  maxHeight = 14000
): Promise<HTMLCanvasElement | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解码图片文件'));
      el.src = url;
    });
    const natW = Math.max(1, img.naturalWidth || img.width);
    const natH = Math.max(1, img.naturalHeight || img.height);
    let targetW = natW;
    let targetH = natH;
    if (targetW > maxWidth) {
      const ratio = maxWidth / targetW;
      targetW = maxWidth;
      targetH = Math.max(1, Math.round(targetH * ratio));
    }
    if (targetH > maxHeight) {
      const ratio = maxHeight / targetH;
      targetH = maxHeight;
      targetW = Math.max(1, Math.round(targetW * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasRegion(source: HTMLCanvasElement, x: number, y: number, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return source;
  context.drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

function findColoredWeekGrid(canvas: HTMLCanvasElement) {
  if (canvas.height < canvas.width * 2) return null;
  const context = canvas.getContext('2d');
  return context ? detectColoredWeekGrid(
    context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height
  ) : null;
}

/** Label each weekday image by preserving its original header and copying the time column. */
export async function renderWeekImageRegionsForAi(file: File): Promise<string[]> {
  const canvas = await loadImageFileToCanvas(file, 1600, 14000);
  if (!canvas) return [];
  const grid = findColoredWeekGrid(canvas);
  if (!grid || grid.bottom - grid.top < canvas.width) return [];
  const labelWidth = grid.days[0] - grid.left;
  const height = grid.bottom - grid.top;
  const scale = Math.min(1.6, 2600 / height);
  return grid.days.slice(0, -1).flatMap((left, day) => {
    const width = grid.days[day + 1] - left;
    const image = document.createElement('canvas');
    image.width = Math.round((labelWidth + width) * scale);
    image.height = Math.round(height * scale) + 36;
    const context = image.getContext('2d');
    if (!context) return [];
    context.fillStyle = 'white';
    context.fillRect(0, 0, image.width, image.height);
    context.fillStyle = 'black';
    context.font = 'bold 26px sans-serif';
    context.fillText(`星期${'一二三四五六日'[day]} (Day ${day + 1})`, 8, 27);
    context.drawImage(canvas, grid.left, grid.top, labelWidth, height, 0, 36, labelWidth * scale, height * scale);
    context.drawImage(canvas, left, grid.top, width, height, labelWidth * scale, 36, width * scale, height * scale);
    return [image.toDataURL('image/jpeg', 0.85)];
  });
}

async function extractOcrPagesFromCanvas(
  canvas: HTMLCanvasElement,
  pageIndex: number,
  onProgress?: (message: string) => void
): Promise<{ page: PdfPageItems | null; errorMsg: string }> {
  const slicePlans = planLongImageSlices(canvas.width, canvas.height);
  let pageItems: PdfTextFragment[] = [];
  let ocrFailureMsg = '';

  if (slicePlans.length > 1) {
    const srcCtx = canvas.getContext('2d', { willReadFrequently: true });
    const sliceOutputs: SlicedOcrItemInput[] = [];
    let prevEndY = 0;

    for (let idx = 0; idx < slicePlans.length; idx++) {
      const plan = slicePlans[idx];
      onProgress?.(`正在分段识别图像文字（第 ${idx + 1}/${slicePlans.length} 段）...`);

      let sliceStartY = plan.y;
      let sliceEndY = Math.min(canvas.height, plan.y + plan.height);
      if (srcCtx) {
        if (idx > 0) {
          const minStart = Math.max(0, plan.y - 56);
          const maxStart = Math.min(
            canvas.height - 160,
            Math.max(minStart, Math.min(plan.y + 56, prevEndY - 48))
          );
          sliceStartY = findSafeVerticalCutY(
            srcCtx,
            canvas.width,
            plan.y,
            minStart,
            maxStart
          );
        }
        if (idx < slicePlans.length - 1) {
          const minEnd = Math.max(sliceStartY + 160, sliceEndY - 56);
          const maxEnd = Math.min(canvas.height, sliceEndY + 56);
          sliceEndY = findSafeVerticalCutY(
            srcCtx,
            canvas.width,
            sliceEndY,
            minEnd,
            maxEnd
          );
        }
      }
      prevEndY = sliceEndY;

      const actualH = Math.max(1, sliceEndY - sliceStartY);
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = actualH;
      const sliceCtx = sliceCanvas.getContext('2d');
      if (!sliceCtx) continue;
      sliceCtx.fillStyle = '#FFFFFF';
      sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      sliceCtx.drawImage(
        canvas,
        0,
        sliceStartY,
        canvas.width,
        actualH,
        0,
        0,
        canvas.width,
        actualH
      );

      const ocrRes = await recognizeImageOcr(sliceCanvas.toDataURL('image/png'));
      if (!ocrRes.ok) {
        ocrFailureMsg = ocrRes.error || ocrFailureMsg;
        continue;
      }
      sliceOutputs.push({
        sliceY: sliceStartY,
        sliceHeight: actualH,
        items: ocrLinesToPageFragments(ocrRes.lines, sliceCanvas.width, actualH),
      });
    }

    if (sliceOutputs.length > 0) {
      pageItems = mergeSlicedOcrItems(sliceOutputs, canvas.height);
    }
  } else {
    const ocrRes = await recognizeImageOcr(canvas.toDataURL('image/png'));
    if (!ocrRes.ok) {
      ocrFailureMsg = ocrRes.error || ocrFailureMsg;
    } else {
      pageItems = ocrLinesToPageFragments(ocrRes.lines, canvas.width, canvas.height);
    }
  }

  return {
    page:
      pageItems.length > 0
        ? {
            pageIndex,
            width: canvas.width,
            height: canvas.height,
            items: pageItems,
          }
        : null,
    errorMsg: ocrFailureMsg,
  };
}

/** Yield one PDF page at a time so scanned pages survive mixed text/image documents. */
export async function* readPdfPagesForAi(file: File) {
  const { pdf, OPS } = await loadPdfDocument(file);
  try {
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const items: PdfTextFragment[] = [];

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem)) continue;
        const str = String(rawItem.str || '');
        if (!str.trim()) continue;
        const transform = Array.isArray(rawItem.transform)
          ? rawItem.transform
          : [1, 0, 0, 1, 0, 0];
        items.push({
          str,
          x: Number(transform[4] || 0),
          y: Number(transform[5] || 0),
          width: Number(rawItem.width || 0),
          height: Number(rawItem.height || 0),
        });
      }
      const text = buildLineClusteredTextFromOcrPages([{
        pageIndex: pageNo - 1, width: viewport.width, height: viewport.height, items,
      }]).trim();
      yield {
        pageNo,
        totalPages: pdf.numPages,
        text,
        renderImage: async () => {
          const canvas = await renderPdfPageToCanvas(page, OPS);
          return canvas?.toDataURL('image/jpeg', 0.86);
        },
      };
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }
}

/**
 * Renders an image file to a compressed JPEG data URL suitable for AI vision models.
 */
export async function renderImageFileToDataUrlForAi(file: File): Promise<string> {
  const canvas = await loadImageFileToCanvas(file, 1600, 3200);
  if (!canvas) {
    throw new Error('无法初始化画布读取课表图片');
  }
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Extracts text from a timetable screenshot using offline WinRT / ML Kit OCR (with long-image slicing).
 */
export async function extractImageOcrTextForAi(
  file: File,
  onProgress?: (message: string) => void
): Promise<string> {
  if (!isNativeOcrAvailable()) return '';
  const canvas = await loadImageFileToCanvas(file, 1600, 14000);
  if (!canvas) return '';
  const { page } = await extractOcrPagesFromCanvas(canvas, 0, onProgress);
  if (!page) return '';
  return buildLineClusteredTextFromOcrPages([page]).trim();
}

/**
 * Extracts text from an already-captured Data URL screenshot using offline WinRT / ML Kit OCR.
 */
export async function extractDataUrlOcrTextForAi(
  dataUrl: string,
  onProgress?: (message: string) => void
): Promise<string> {
  if (!dataUrl || !isNativeOcrAvailable()) return '';
  onProgress?.('正在通过本地离线 OCR 提取截图文字...');
  const ocrRes = await recognizeImageOcr(dataUrl);
  if (!ocrRes.ok || !ocrRes.lines.length) return '';
  const fragments = ocrLinesToPageFragments(ocrRes.lines, 1440, 2000);
  const clustered = buildLineClusteredTextFromOcrPages([
    {
      pageIndex: 0,
      width: 1440,
      height: 2000,
      items: fragments,
    },
  ]).trim();
  if (clustered) return clustered;
  return ocrRes.lines
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

/**
 * Offline browser/Electron/Capacitor PDF file parser powered by bundled pdfjs-dist worker,
 * with automatic high-resolution image extraction + offline WinRT / ML Kit OCR fallback.
 */
export async function parseSchedulePdfFile(
  file: File,
  onProgress?: (message: string) => void
): Promise<ParseResult> {
  onProgress?.('正在解析 PDF 文本图层...');
  const { pdf, OPS } = await loadPdfDocument(file);

  try {
    const pages: PdfPageItems[] = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const items: PdfTextFragment[] = [];

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem)) continue;
        const str = String(rawItem.str || '');
        if (!str.trim()) continue;
        const transform = Array.isArray(rawItem.transform)
          ? rawItem.transform
          : [1, 0, 0, 1, 0, 0];
        items.push({
          str,
          x: Number(transform[4] || 0),
          y: Number(transform[5] || 0),
          width: Number(rawItem.width || 0),
          height: Number(rawItem.height || 0),
        });
      }

      pages.push({
        pageIndex: pageNo - 1,
        width: viewport.width,
        height: viewport.height,
        items,
      });
    }

    const textRes = reconstructScheduleFromPdfPages(pages);
    if (textRes.entries.length > 0) {
      return textRes;
    }

    // Fallback for image-embedded / scanned PDFs (such as html2canvas + pdfmake exports)
    onProgress?.('检测到图片型课表 PDF，正在提取高清图像与表格网格...');
    const maxOcrPages = Math.min(pdf.numPages, 6);
    const canvases: HTMLCanvasElement[] = [];
    for (let pageNo = 1; pageNo <= maxOcrPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const canvas = await renderPdfPageToCanvas(page, OPS);
      if (canvas) canvases.push(canvas);
    }

    if (canvases.length === 0) {
      return textRes;
    }

    return await parseCanvasesWithOfflineOcr(canvases, onProgress);
  } finally {
    await pdf.destroy();
  }
}

/**
 * Direct offline OCR timetable parser for local screenshot images (.png / .jpg / .webp).
 */
export async function parseScheduleImageFile(
  file: File,
  onProgress?: (message: string) => void
): Promise<ParseResult> {
  onProgress?.('正在读取课表图片并分析网格结构...');
  const canvas = await loadImageFileToCanvas(file, 1600, 14000);
  if (!canvas) {
    return {
      courses: [],
      schedules: [],
      entries: [],
      warnings: ['无法初始化画布进行图像解析'],
      strategyUsed: 'empty',
    };
  }
  const grid = findColoredWeekGrid(canvas);
  if (!grid) return parseCanvasesWithOfflineOcr([canvas], onProgress);
  const cropped = canvasRegion(canvas, grid.left, grid.top, grid.right - grid.left + 1, grid.bottom - grid.top);
  const result = await parseCanvasesWithOfflineOcr([cropped], onProgress);
  return { ...result, warnings: ['已只识别上方周课表网格。请核对窄列中的课程名称与周次。', ...result.warnings] };
}
