import type { NativeOcrLine, NativeOcrWord } from '@/services/nativeBridge';

export interface CellBox {
  id: string;
  rowIdx: number;
  colIdx: number;
  rowSpan: number;
  subColIdx: number;
  subRowIdx: number;
  x: number;
  y: number;
  width: number;
  height: number;
  isEmpty: boolean;
}

export interface DetectedGridResult {
  hasGrid: boolean;
  tableTop: number;
  tableBottom: number;
  rowBoundaries: number[];
  colBoundaries: number[];
  cells: CellBox[];
}

export interface SpriteCellPlacement {
  cell: CellBox;
  sheetIndex: number;
  dstX: number;
  dstY: number;
  dstW: number;
  dstH: number;
}

export interface SpriteSheetBundle {
  sheetIndex: number;
  width: number;
  height: number;
  dataUrl: string;
  placements: SpriteCellPlacement[];
}

const FULL_TO_HALF_DIGITS: Record<string, string> = {
  '０': '0',
  '１': '1',
  '２': '2',
  '３': '3',
  '４': '4',
  '５': '5',
  '６': '6',
  '７': '7',
  '８': '8',
  '９': '9',
};

/**
 * Normalizes noisy OCR line strings (CJK spacing, misread dashes in week/slot ranges, clock separators).
 */
export function normalizeOcrText(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/[０-９]/g, (ch) => FULL_TO_HALF_DIGITS[ch] || ch)
    .replace(/：/g, ':')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/、/g, ',')
    .replace(/\u00a0/g, ' ')
    .trim();

  // Fix clock ranges such as "08 : 00 . 08 : 45" or "10:55·11:40" -> "08:00-08:45"
  text = text.replace(
    /(\d{1,2})\s*:\s*(\d)\s*(\d)\s*[.．。·・•一—–~～-]\s*(\d)\s*(\d?)\s*:\s*(\d)\s*(\d)/g,
    (_, h1, m1a, m1b, h2a, h2b, m2a, m2b) =>
      `${h1}:${m1a}${m1b}-${h2a}${h2b}:${m2a}${m2b}`
  );
  text = text.replace(
    /(\d{1,2})\s*:\s*(\d{2})\s*[.．。·・•一—–~～-]\s*(\d{1,2})\s*:\s*(\d{2})/g,
    '$1:$2-$3:$4'
  );

  // Collapse stray spaces between adjacent digits (e.g. "1 1", "B 301", "1 5 周")
  text = text.replace(/(\d)\s+(\d)/g, '$1$2').replace(/(\d)\s+(\d)/g, '$1$2');

  if (/周|节|\d\s*[:\-一—–]\s*\d/.test(text)) {
    text = text
      .replace(/(\d)\s*[一—–]\s*(\d)/g, '$1-$2')
      .replace(/\s*:\s*/g, ':')
      .replace(/(\d)\s*-\s*(\d)/g, '$1-$2')
      .replace(/(\d)\s+(周|节)/g, '$1$2');
  }

  return text
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNeutralBorderPixel(
  rgba: Uint8ClampedArray,
  idx: number
): boolean {
  const a = rgba[idx + 3];
  if (a < 40) return false;
  const r = rgba[idx];
  const g = rgba[idx + 1];
  const b = rgba[idx + 2];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max < 228 && max - min < 38;
}

function isDarkInkPixel(
  rgba: Uint8ClampedArray,
  idx: number
): boolean {
  const a = rgba[idx + 3];
  if (a < 40) return false;
  const lum = (rgba[idx] + rgba[idx + 1] + rgba[idx + 2]) / 3;
  return lum < 215;
}

function clusterPositions(positions: number[], mergeGap = 7): number[] {
  if (positions.length === 0) return [];
  const groups: Array<[number, number]> = [];
  for (const p of positions) {
    const last = groups[groups.length - 1];
    if (!last || p - last[1] > mergeGap) {
      groups.push([p, p]);
    } else {
      last[1] = p;
    }
  }
  return groups.map(([a, b]) => Math.round((a + b) / 2));
}

function hasHorizontalBorderSegment(
  rgba: Uint8ClampedArray,
  imgW: number,
  yCenter: number,
  xStart: number,
  xEnd: number,
  minRatio = 0.68
): boolean {
  const span = xEnd - xStart;
  if (span < 20) return false;
  const pad = Math.min(10, Math.floor(span * 0.1));
  const sx = xStart + pad;
  const ex = xEnd - pad;
  if (ex <= sx) return false;

  const totalSamples = Math.max(1, Math.floor((ex - sx) / 2));
  for (let dy = -4; dy <= 4; dy++) {
    const y = yCenter + dy;
    if (y < 0) continue;
    let hits = 0;
    for (let x = sx; x < ex; x += 2) {
      if (isNeutralBorderPixel(rgba, (y * imgW + x) * 4)) {
        hits++;
      }
    }
    if (hits / totalSamples >= minRatio) {
      return true;
    }
  }
  return false;
}

function findInternalSplitLines(
  rgba: Uint8ClampedArray,
  imgW: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  axis: 'vertical' | 'horizontal',
  minRatio = 0.66
): number[] {
  const w = x1 - x0;
  const h = y1 - y0;
  if (axis === 'vertical') {
    if (w < 90 || h < 35) return [];
    const marginX = Math.max(16, Math.floor(w * 0.16));
    const yPad = Math.max(8, Math.floor(h * 0.08));
    const sy = y0 + yPad;
    const ey = y1 - yPad;
    const total = Math.max(1, Math.floor((ey - sy) / 2));
    const hitsX: number[] = [];
    for (let x = x0 + marginX; x <= x1 - marginX; x++) {
      let hits = 0;
      for (let y = sy; y < ey; y += 2) {
        if (isNeutralBorderPixel(rgba, (y * imgW + x) * 4)) {
          hits++;
        }
      }
      if (hits / total >= minRatio) {
        hitsX.push(x);
      }
    }
    return clusterPositions(hitsX, 8);
  } else {
    if (h < 70 || w < 45) return [];
    const marginY = Math.max(18, Math.floor(h * 0.18));
    const xPad = Math.min(8, Math.max(4, Math.floor(w * 0.03)));
    const sx = x0 + xPad;
    const ex = x1 - xPad;
    const total = Math.max(1, Math.floor((ex - sx) / 2));
    const hitsY: number[] = [];
    for (let y = y0 + marginY; y <= y1 - marginY; y++) {
      let hits = 0;
      for (let x = sx; x < ex; x += 2) {
        if (isNeutralBorderPixel(rgba, (y * imgW + x) * 4)) {
          hits++;
        }
      }
      if (hits / total >= Math.max(0.84, minRatio)) {
        hitsY.push(y);
      }
    }
    return clusterPositions(hitsY, 7);
  }
}

function measureCellInkRatio(
  rgba: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
  width: number,
  height: number
): number {
  const inset = Math.min(6, Math.floor(Math.min(width, height) * 0.15));
  const sx = x + inset;
  const ex = x + width - inset;
  const sy = y + inset;
  const ey = y + height - inset;
  if (ex <= sx + 4 || ey <= sy + 4) return 0;

  let dark = 0;
  let total = 0;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 140));
  for (let py = sy; py < ey; py += step) {
    for (let px = sx; px < ex; px += step) {
      total++;
      if (isDarkInkPixel(rgba, (py * imgW + px) * 4)) {
        dark++;
      }
    }
  }
  return total > 0 ? dark / total : 0;
}

/** Finds a seven-day header above a contiguous colored grid in a tall webpage capture. */
export function detectColoredWeekGrid(rgba: Uint8ClampedArray, width: number, height: number) {
  if (width < 250 || height < width * 2) return null;
  const sampleStep = Math.max(2, Math.floor(width / 160));
  function coloredRow(y: number, left: number, right: number) {
    let colors = 0;
    let samples = 0;
    for (let x = left; x <= right; x += sampleStep) {
      const p = (y * width + x) * 4;
      const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
      if (Math.max(r, g, b) - Math.min(r, g, b) >= 14) colors++;
      samples++;
    }
    return colors / samples > 0.55;
  }
  for (let headerBottom = 18; headerBottom < Math.min(720, height / 3); headerBottom++) {
    if (!coloredRow(headerBottom + 3, 0, width - 1) ||
        coloredRow(headerBottom - 3, 0, width - 1)) continue;
    const lines: number[] = [];
    for (let x = 0; x < width; x++) {
      let hits = 0;
      for (let y = headerBottom - 17; y < headerBottom - 3; y++) {
        if (isNeutralBorderPixel(rgba, (y * width + x) * 4)) hits++;
      }
      if (hits >= 12) lines.push(x);
    }
    const columns = clusterPositions(lines, 3);
    if (columns.length < 9) continue;
    const days = columns.slice(-8);
    const dayWidth = (days[7] - days[0]) / 7;
    if (dayWidth < width * 0.06 || !days.slice(1).every((x, i) => Math.abs(x - days[i] - dayWidth) < dayWidth * 0.15)) continue;
    const left = columns[0], right = days[7];
    if (right - left < width * 0.72 || days[0] - left < dayWidth) continue;
    let top = Math.max(0, headerBottom - 25);
    while (top > 0 && top > headerBottom - 80 &&
      isNeutralBorderPixel(rgba, (top * width + left) * 4)) top--;
    let lastColored = headerBottom + 3;
    for (let y = lastColored + 1; y < height; y++) {
      if (coloredRow(y, left, right)) lastColored = y;
      else if (y - lastColored > 12) break;
    }
    if (lastColored - headerBottom < width * 0.7 || height - lastColored < 20) continue;
    return { top, left, right, bottom: Math.min(height, lastColored + 3), days };
  }
  return null;
}

/**
 * Detects the main timetable grid lines inside an RGBA buffer (ignoring trailing summary tables),
 * preserves rowspan-merged blocks, and splits side-by-side dual courses / period rows locally.
 */
export function detectMainTableGrid(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): DetectedGridResult {
  const emptyRes: DetectedGridResult = {
    hasGrid: false,
    tableTop: 0,
    tableBottom: 0,
    rowBoundaries: [],
    colBoundaries: [],
    cells: [],
  };

  if (width < 200 || height < 120) return emptyRes;

  // 1. Find full-width horizontal border lines (> 55% of image width)
  const rawHLines: number[] = [];
  const xSampleTotal = Math.max(1, Math.floor(width / 3));
  for (let y = 0; y < height; y++) {
    let hits = 0;
    for (let x = 0; x < width; x += 3) {
      if (isNeutralBorderPixel(rgba, (y * width + x) * 4)) {
        hits++;
      }
    }
    if (hits / xSampleTotal >= 0.55) {
      rawHLines.push(y);
    }
  }
  const allHLines = clusterPositions(rawHLines, 7);
  if (allHLines.length < 3) return emptyRes;

  // 2. Probe up to the first 12 horizontal bands to locate the real weekday header row
  //    with >= 5 vertical column borders, skipping mobile status bars / app headers in long screenshots.
  const maxProbeBands = Math.min(allHLines.length - 1, 12);
  let headerIdx = -1;
  let headerVLines: number[] = [];
  for (let i = 0; i < maxProbeBands; i++) {
    const bandTop = allHLines[i];
    const bandBot = allHLines[i + 1];
    if (bandBot - bandTop < 16) continue;
    const bandSamples = Math.max(1, Math.floor((bandBot - bandTop - 6) / 2));
    if (bandSamples <= 0) continue;

    const rawBandVLines: number[] = [];
    for (let x = 0; x < width; x++) {
      let hits = 0;
      for (let y = bandTop + 3; y <= bandBot - 3; y += 2) {
        if (isNeutralBorderPixel(rgba, (y * width + x) * 4)) {
          hits++;
        }
      }
      if (hits / bandSamples >= 0.65) {
        rawBandVLines.push(x);
      }
    }
    const clustered = clusterPositions(rawBandVLines, 7);
    if (clustered.length >= 5) {
      headerIdx = i;
      headerVLines = clustered;
      break;
    }
  }
  if (headerIdx < 0 || headerVLines.length < 5) return emptyRes;

  // 3. Determine exact vertical extent of main timetable (stop before any gap/auxiliary table)
  const mainHBounds: number[] = [allHLines[headerIdx]];
  for (let i = headerIdx; i < allHLines.length - 1; i++) {
    const y0 = allHLines[i];
    const y1 = allHLines[i + 1];
    if (y1 - y0 < 12) continue;

    // Count how many header-anchored vertical lines remain solid across [y0, y1]
    let continuousCols = 0;
    const bandSamples = Math.max(1, Math.floor((y1 - y0 - 8) / 2));
    if (bandSamples > 0) {
      for (const vx of headerVLines) {
        let colHits = 0;
        for (let y = y0 + 4; y < y1 - 4; y += 2) {
          let anyBorder = false;
          for (let dx = -3; dx <= 3; dx++) {
            const px = Math.min(width - 1, Math.max(0, vx + dx));
            if (isNeutralBorderPixel(rgba, (y * width + px) * 4)) {
              anyBorder = true;
              break;
            }
          }
          if (anyBorder) colHits++;
        }
        if (colHits / bandSamples >= 0.65) {
          continuousCols++;
        }
      }
    }

    if (continuousCols < Math.max(4, Math.floor(headerVLines.length * 0.55))) {
      break;
    }
    mainHBounds.push(y1);
  }

  if (mainHBounds.length < 3) return emptyRes;

  // 4. Scan all vertical lines across the full main table height (>= 80% continuity)
  //    to keep sub-header period columns (e.g. "上午/下午") while rejecting partial dual-course splits
  const tableTopY = mainHBounds[0];
  const tableBotY = mainHBounds[mainHBounds.length - 1];
  const fullSamples = Math.max(1, Math.floor((tableBotY - tableTopY) / 3));
  const rawFullVLines: number[] = [];
  for (let x = 0; x < width; x++) {
    let hits = 0;
    for (let y = tableTopY; y <= tableBotY; y += 3) {
      if (isNeutralBorderPixel(rgba, (y * width + x) * 4)) {
        hits++;
      }
    }
    if (hits / fullSamples >= 0.8) {
      rawFullVLines.push(x);
    }
  }
  const mainVLines = clusterPositions(rawFullVLines, 7);
  if (mainVLines.length < 5) return emptyRes;

  const numRows = mainHBounds.length - 1;
  const numCols = mainVLines.length - 1;
  const consumed: boolean[][] = Array.from({ length: numRows }, () =>
    Array(numCols).fill(false)
  );
  const cells: CellBox[] = [];
  let cellSeq = 0;

  for (let r = 0; r < numRows; r++) {
    for (let c = 0; c < numCols; c++) {
      if (consumed[r][c]) continue;

      const x0 = mainVLines[c];
      const x1 = mainVLines[c + 1];
      let endR = r;

      // Expand downward if bottom horizontal border is absent inside column [x0, x1] (rowspan)
      while (
        endR + 1 < numRows &&
        !hasHorizontalBorderSegment(
          rgba,
          width,
          mainHBounds[endR + 1],
          x0,
          x1,
          0.65
        )
      ) {
        endR++;
        consumed[endR][c] = true;
      }
      consumed[r][c] = true;

      const y0 = mainHBounds[r];
      const y1 = mainHBounds[endR + 1];
      const rowSpan = endR - r + 1;

      // Narrow leading period-group label column (e.g. "上午" / "下午") or slot-label column
      const colW = x1 - x0;
      const internalY =
        r > 0 && colW < width * 0.15
          ? findInternalSplitLines(rgba, width, x0, y0, x1, y1, 'horizontal', 0.62)
          : [];
      const internalX =
        r > 0 && colW >= width * 0.08
          ? findInternalSplitLines(rgba, width, x0, y0, x1, y1, 'vertical', 0.65)
          : [];

      const yStops = [y0, ...internalY, y1];
      const xStops = [x0, ...internalX, x1];

      for (let sy = 0; sy < yStops.length - 1; sy++) {
        for (let sx = 0; sx < xStops.length - 1; sx++) {
          const cx = xStops[sx];
          const cy = yStops[sy];
          const cw = xStops[sx + 1] - cx;
          const ch = yStops[sy + 1] - cy;
          if (cw < 16 || ch < 14) continue;
          const ink = measureCellInkRatio(rgba, width, cx, cy, cw, ch);
          cells.push({
            id: `cell-${cellSeq++}`,
            rowIdx: r,
            colIdx: c,
            rowSpan,
            subColIdx: sx,
            subRowIdx: sy,
            x: cx,
            y: cy,
            width: cw,
            height: ch,
            isEmpty: ink < 0.0018,
          });
        }
      }
    }
  }

  return {
    hasGrid: cells.length >= 10,
    tableTop: mainHBounds[0],
    tableBottom: mainHBounds[mainHBounds.length - 1],
    rowBoundaries: mainHBounds,
    colBoundaries: mainVLines,
    cells,
  };
}

/**
 * Strips thin border-line pixels inside a cropped cell canvas so OCR never merges border strokes with CJK radicals.
 */
export function cleanBorderPixelsInCellRgba(
  rgba: Uint8ClampedArray,
  w: number,
  h: number
): void {
  const clearMargin = 5;
  // Clear outer 2px frame unconditionally
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < 2 || x >= w - 2 || y < 2 || y >= h - 2) {
        const idx = (y * w + x) * 4;
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
        rgba[idx + 3] = 255;
      }
    }
  }

  // Also erase residual vertical/horizontal border lines near inner 2..5px rim
  for (let x = 2; x < Math.min(clearMargin, w); x++) {
    let colDark = 0;
    for (let y = 0; y < h; y++) {
      if (isNeutralBorderPixel(rgba, (y * w + x) * 4)) colDark++;
    }
    if (colDark > h * 0.75) {
      for (let y = 0; y < h; y++) {
        const idx = (y * w + x) * 4;
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
      }
    }
  }
  for (let x = Math.max(0, w - clearMargin); x < w - 2; x++) {
    let colDark = 0;
    for (let y = 0; y < h; y++) {
      if (isNeutralBorderPixel(rgba, (y * w + x) * 4)) colDark++;
    }
    if (colDark > h * 0.75) {
      for (let y = 0; y < h; y++) {
        const idx = (y * w + x) * 4;
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
      }
    }
  }
}

/**
 * Browser-only helper: packs all non-empty inset-cleaned cell crops onto clean white sprite sheet PNGs.
 */
export function buildCellSpriteSheetsFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  cells: CellBox[]
): SpriteSheetBundle[] {
  const nonEmpty = cells.filter((c) => !c.isEmpty);
  if (nonEmpty.length === 0) return [];

  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return [];

  const MAX_SHEET_W = 2200;
  const MAX_SHEET_H = 2600;
  const OUTER_MARGIN = 24;
  const CELL_GAP = 36;
  const CELL_INNER_PAD = 16;

  interface PreparedCrop {
    cell: CellBox;
    canvas: HTMLCanvasElement;
    w: number;
    h: number;
  }

  const crops: PreparedCrop[] = [];
  for (const cell of nonEmpty) {
    const rawCrop = document.createElement('canvas');
    rawCrop.width = cell.width;
    rawCrop.height = cell.height;
    const rawCtx = rawCrop.getContext('2d', { willReadFrequently: true });
    if (!rawCtx) continue;

    rawCtx.fillStyle = '#FFFFFF';
    rawCtx.fillRect(0, 0, cell.width, cell.height);
    rawCtx.drawImage(
      sourceCanvas,
      cell.x,
      cell.y,
      cell.width,
      cell.height,
      0,
      0,
      cell.width,
      cell.height
    );

    const imgData = rawCtx.getImageData(0, 0, cell.width, cell.height);
    cleanBorderPixelsInCellRgba(imgData.data, cell.width, cell.height);
    rawCtx.putImageData(imgData, 0, 0);

    // Keep high-res cells at 1.0x native sharpness; only upscale compact low-res cells,
    // and cap scaling so ultra-tall cells from long screenshots still fit inside a sprite sheet.
    const rawScale =
      cell.height < 80
        ? 1.75
        : cell.height < 160 || cell.width < 280
          ? 1.35
          : 1.0;
    const maxScaleW = Math.max(
      0.25,
      (MAX_SHEET_W - OUTER_MARGIN * 2 - CELL_INNER_PAD * 2) / Math.max(1, cell.width)
    );
    const maxScaleH = Math.max(
      0.25,
      (MAX_SHEET_H - OUTER_MARGIN * 2 - CELL_INNER_PAD * 2) / Math.max(1, cell.height)
    );
    const scale = Math.min(rawScale, maxScaleW, maxScaleH);
    const drawW = Math.max(1, Math.round(cell.width * scale));
    const drawH = Math.max(1, Math.round(cell.height * scale));
    const scaledW = drawW + CELL_INNER_PAD * 2;
    const scaledH = drawH + CELL_INNER_PAD * 2;

    const padded = document.createElement('canvas');
    padded.width = scaledW;
    padded.height = scaledH;
    const pCtx = padded.getContext('2d');
    if (!pCtx) continue;
    pCtx.fillStyle = '#FFFFFF';
    pCtx.fillRect(0, 0, scaledW, scaledH);
    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = 'high';
    pCtx.drawImage(
      rawCrop,
      CELL_INNER_PAD,
      CELL_INNER_PAD,
      drawW,
      drawH
    );

    crops.push({ cell, canvas: padded, w: scaledW, h: scaledH });
  }

  // Pack crops into 1+ sprite sheets
  const sheets: Array<{
    sheetIndex: number;
    width: number;
    height: number;
    items: Array<{ crop: PreparedCrop; x: number; y: number }>;
  }> = [];

  let curSheetIndex = 0;
  let curItems: Array<{ crop: PreparedCrop; x: number; y: number }> = [];
  let cursorX = OUTER_MARGIN;
  let cursorY = OUTER_MARGIN;
  let rowMaxH = 0;
  let usedW = OUTER_MARGIN;

  const finalizeSheet = () => {
    if (curItems.length === 0) return;
    const finalW = Math.max(usedW + OUTER_MARGIN, 256);
    const finalH = Math.max(cursorY + rowMaxH + OUTER_MARGIN, 128);
    sheets.push({
      sheetIndex: curSheetIndex++,
      width: finalW,
      height: finalH,
      items: curItems,
    });
    curItems = [];
    cursorX = OUTER_MARGIN;
    cursorY = OUTER_MARGIN;
    rowMaxH = 0;
    usedW = OUTER_MARGIN;
  };

  for (const crop of crops) {
    if (cursorX + crop.w + OUTER_MARGIN > MAX_SHEET_W && curItems.length > 0) {
      cursorY += rowMaxH + CELL_GAP;
      cursorX = OUTER_MARGIN;
      rowMaxH = 0;
    }
    if (
      cursorY + crop.h + OUTER_MARGIN > MAX_SHEET_H &&
      curItems.length > 0
    ) {
      finalizeSheet();
    }
    curItems.push({ crop, x: cursorX, y: cursorY });
    rowMaxH = Math.max(rowMaxH, crop.h);
    cursorX += crop.w + CELL_GAP;
    usedW = Math.max(usedW, cursorX - CELL_GAP);
  }
  finalizeSheet();

  return sheets.map((s) => {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = s.width;
    outCanvas.height = s.height;
    const ctx = outCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, s.width, s.height);
      for (const it of s.items) {
        ctx.drawImage(it.crop.canvas, it.x, it.y);
      }
    }
    const placements: SpriteCellPlacement[] = s.items.map((it) => ({
      cell: it.crop.cell,
      sheetIndex: s.sheetIndex,
      dstX: it.x,
      dstY: it.y,
      dstW: it.crop.w,
      dstH: it.crop.h,
    }));
    return {
      sheetIndex: s.sheetIndex,
      width: s.width,
      height: s.height,
      dataUrl: outCanvas.toDataURL('image/png'),
      placements,
    };
  });
}

const CJK_CHAR_END_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef()（）*]/;
const CJK_CHAR_START_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef()（）*]/;

function joinCellOcrLineWords(words: NativeOcrWord[]): string {
  if (words.length === 0) return '';
  const sorted = [...words].sort((a, b) => a.x - b.x);
  const avgH =
    sorted.reduce((sum, w) => sum + Math.max(10, w.height), 0) / sorted.length;

  let out = sorted[0].text.trim();
  let prevEnd = sorted[0].x + sorted[0].width;
  let prevText = out;

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const t = cur.text.trim();
    if (!t) continue;
    const gap = cur.x - prevEnd;
    const prevLast = prevText[prevText.length - 1] || '';
    const nextFirst = t[0] || '';
    const bothCjkOrPunct =
      CJK_CHAR_END_RE.test(prevLast) && CJK_CHAR_START_RE.test(nextFirst);

    const needsSpace = bothCjkOrPunct
      ? gap > avgH * 0.42
      : gap > avgH * 0.22;

    if (needsSpace && out && !out.endsWith(' ')) {
      out += ' ';
    }
    out += t;
    prevEnd = Math.max(prevEnd, cur.x + cur.width);
    prevText = t;
  }
  return normalizeOcrText(out);
}

function extractLinesForWords(words: NativeOcrWord[]): string[] {
  if (words.length === 0) return [];
  const sorted = [...words].sort((a, b) => a.y - b.y || a.x - b.x);
  const avgH =
    sorted.reduce((sum, w) => sum + Math.max(10, w.height), 0) / sorted.length;
  const tol = Math.max(8, avgH * 0.55);

  const visualLines: Array<{ centerY: number; words: NativeOcrWord[] }> = [];
  for (const w of sorted) {
    const cy = w.y + w.height / 2;
    const existing = visualLines.find((l) => Math.abs(l.centerY - cy) <= tol);
    if (existing) {
      existing.words.push(w);
      existing.centerY =
        existing.words.reduce((s, item) => s + item.y + item.height / 2, 0) /
        existing.words.length;
    } else {
      visualLines.push({ centerY: cy, words: [w] });
    }
  }
  visualLines.sort((a, b) => a.centerY - b.centerY);

  return visualLines
    .map((vl) => joinCellOcrLineWords(vl.words))
    .filter(Boolean);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isPureSlotAxisCell(lines: string[]): boolean {
  const joined = lines.join(' ').trim();
  if (!joined || /\d\s*周/.test(joined)) return false;
  const withoutClocks = joined
    .replace(/\(\s*\d{1,2}:\d{2}\s*[-~～至到—–]\s*\d{1,2}:\d{2}\s*\)/g, '')
    .replace(/\d{1,2}:\d{2}\s*[-~～至到—–]\s*\d{1,2}:\d{2}/g, '')
    .replace(/\s+/g, '');
  return (
    /^第?(?:[一二三四五六七八九十]+|\d{1,2})节$/.test(withoutClocks) ||
    /^第?\d{1,2}[-~到]\d{1,2}节?$/.test(withoutClocks)
  );
}

function isWeekdayHeaderText(text: string): boolean {
  return /星期[一二三四五六日天]|周[一二三四五六日天]|\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/i.test(
    text.replace(/\s+/g, '')
  );
}

function isPeriodGroupColumn(linesList: string[][]): boolean {
  let periodHits = 0;
  for (const lines of linesList) {
    const joined = lines.join('').replace(/\s+/g, '');
    if (/^(?:上午|下午|晚上)$/.test(joined)) {
      periodHits++;
    }
  }
  return periodHits >= 1;
}

/**
 * Reconstructs clean semantic HTML <table> from per-sheet OCR lines + cell placements.
 */
export function reconstructHtmlFromOcrCells(
  grid: DetectedGridResult,
  sheetResults: Array<{ sheetIndex: number; lines: NativeOcrLine[] }>,
  allPlacements: SpriteCellPlacement[]
): string {
  const wordsByCellId = new Map<string, NativeOcrWord[]>();
  const placementsBySheet = new Map<number, SpriteCellPlacement[]>();
  for (const p of allPlacements) {
    const arr = placementsBySheet.get(p.sheetIndex) || [];
    arr.push(p);
    placementsBySheet.set(p.sheetIndex, arr);
  }

  for (const sr of sheetResults) {
    const candidates = placementsBySheet.get(sr.sheetIndex) || [];
    for (const line of sr.lines) {
      const words =
        line.words && line.words.length > 0
          ? line.words
          : [];
      for (const w of words) {
        const cx = w.x + w.width / 2;
        const cy = w.y + w.height / 2;
        const owner = candidates.find(
          (p) =>
            cx >= p.dstX &&
            cx <= p.dstX + p.dstW &&
            cy >= p.dstY &&
            cy <= p.dstY + p.dstH
        );
        if (owner) {
          const list = wordsByCellId.get(owner.cell.id) || [];
          list.push(w);
          wordsByCellId.set(owner.cell.id, list);
        }
      }
    }
  }

  const linesByCellId = new Map<string, string[]>();
  for (const cell of grid.cells) {
    const words = wordsByCellId.get(cell.id) || [];
    linesByCellId.set(cell.id, extractLinesForWords(words));
  }

  const numRows = Math.max(0, grid.rowBoundaries.length - 1);
  const numCols = Math.max(0, grid.colBoundaries.length - 1);
  if (numRows < 2 || numCols < 5) return '';

  // Identify horizontal slot labels from header row (row 0) vs body rows
  const headerCells = grid.cells.filter((c) => c.rowIdx === 0);
  const colLinesSummary = Array.from({ length: numCols }, (_, c) =>
    grid.cells
      .filter((cell) => cell.colIdx === c && cell.rowIdx > 0)
      .map((cell) => linesByCellId.get(cell.id) || [])
  );

  // Detect whether col 0 is "上午/下午" and col 1 is "第一节(08:00-08:45)"
  const periodCols = new Set<number>();
  const slotCols = new Set<number>();
  for (let c = 0; c < numCols; c++) {
    const hCell = headerCells.find((cell) => cell.colIdx === c);
    const hText = (hCell ? linesByCellId.get(hCell.id) || [] : []).join(' ');
    if (isWeekdayHeaderText(hText)) continue;
    const pureSlotHits = colLinesSummary[c].filter((lines) =>
      isPureSlotAxisCell(lines)
    ).length;
    if (pureSlotHits >= 1) {
      slotCols.add(c);
    } else if (isPeriodGroupColumn(colLinesSummary[c])) {
      periodCols.add(c);
    }
  }

  // Group cells by rowIdx and expand slot-label sub-rows if a grid row holds multiple slot ticks (e.g. 第一节 + 第二节)
  const slotSubRowsByRow = new Map<number, string[][]>();
  const slotColIdx = slotCols.size > 0 ? Math.min(...Array.from(slotCols)) : 0;

  for (let r = 1; r < numRows; r++) {
    const slotCells = grid.cells
      .filter((c) => c.rowIdx === r && c.colIdx === slotColIdx)
      .sort((a, b) => a.subRowIdx - b.subRowIdx);

    if (slotCells.length >= 2) {
      slotSubRowsByRow.set(
        r,
        slotCells.map((sc) => linesByCellId.get(sc.id) || [])
      );
    } else if (slotCells.length === 1) {
      const lines = linesByCellId.get(slotCells[0].id) || [];
      if (lines.length >= 2 && lines.every((l) => /第.+节/.test(l))) {
        slotSubRowsByRow.set(
          r,
          lines.map((l) => [l])
        );
      } else {
        slotSubRowsByRow.set(r, [lines]);
      }
    } else {
      slotSubRowsByRow.set(r, [[`第${r}节`]]);
    }
  }

  // Compute physical slot row start index for each grid row r >= 1
  const physicalRowStart = new Map<number, number>();
  let totalBodyPhysicalRows = 0;
  for (let r = 1; r < numRows; r++) {
    physicalRowStart.set(r, totalBodyPhysicalRows);
    totalBodyPhysicalRows += (slotSubRowsByRow.get(r) || [[]]).length;
  }

  // Track which header columns match weekdays
  const weekdayByCol = new Map<number, string>();
  for (let c = 0; c < numCols; c++) {
    if (periodCols.has(c) || slotCols.has(c)) continue;
    const hCell = headerCells.find((cell) => cell.colIdx === c);
    const hText = (hCell ? linesByCellId.get(hCell.id) || [] : [])
      .join(' ')
      .replace(/\s+/g, '');
    if (hText && !/节次|时间|时段|午别/.test(hText)) {
      weekdayByCol.set(c, hText);
    }
  }

  const orderedWeekdayCols = Array.from(weekdayByCol.keys()).sort((a, b) => a - b);
  if (orderedWeekdayCols.length < 3) return '';

  const htmlRows: string[] = [];
  htmlRows.push(
    `<tr><th>节次/时间</th>${orderedWeekdayCols
      .map((c) => `<th>${escapeHtml(weekdayByCol.get(c) || '')}</th>`)
      .join('')}</tr>`
  );

  // Build lookup: grid (rowIdx, colIdx) -> cells
  const cellsAt = new Map<string, CellBox[]>();
  for (const cell of grid.cells) {
    if (cell.rowIdx === 0) continue;
    const key = `${cell.rowIdx}:${cell.colIdx}`;
    const arr = cellsAt.get(key) || [];
    arr.push(cell);
    cellsAt.set(key, arr);
  }

  // Track rowspan occupancy per physical row & weekday col
  const occupiedTd = new Set<string>();

  for (let r = 1; r < numRows; r++) {
    const subRows = slotSubRowsByRow.get(r) || [[]];
    const physStart = physicalRowStart.get(r) || 0;

    for (let sIdx = 0; sIdx < subRows.length; sIdx++) {
      const physRow = physStart + sIdx;
      const slotLabel = subRows[sIdx].join(' ') || `第${physRow + 1}节`;
      const tds: string[] = [`<td>${escapeHtml(slotLabel)}</td>`];

      for (const wc of orderedWeekdayCols) {
        if (occupiedTd.has(`${physRow}:${wc}`)) continue;

        if (sIdx === 0) {
          const groupCells = (cellsAt.get(`${r}:${wc}`) || []).sort(
            (a, b) => a.subRowIdx - b.subRowIdx || a.subColIdx - b.subColIdx
          );

          if (groupCells.length === 0) {
            tds.push('<td></td>');
            continue;
          }

          // Calculate total physical rows spanned by this grid cell (covering r .. r + rowSpan - 1)
          const cellRowSpan = groupCells[0].rowSpan;
          let physSpan = 0;
          for (let dr = 0; dr < cellRowSpan; dr++) {
            physSpan += (slotSubRowsByRow.get(r + dr) || [[]]).length;
          }

          // Check if the cell itself is horizontally split into multiple subRowIdx rows (e.g. 2 separate courses in slot 7 and slot 8)
          const distinctSubRows = Array.from(
            new Set(groupCells.map((gc) => gc.subRowIdx))
          ).sort((a, b) => a - b);

          if (distinctSubRows.length >= 2 && distinctSubRows.length === physSpan) {
            const firstSub = groupCells.filter((gc) => gc.subRowIdx === distinctSubRows[0]);
            const contentHtml = firstSub
              .map((gc) => {
                const lines = linesByCellId.get(gc.id) || [];
                return lines.length > 0
                  ? `<div class="course-item">${lines.map(escapeHtml).join('<br>')}</div>`
                  : '';
              })
              .filter(Boolean)
              .join('');
            tds.push(`<td>${contentHtml}</td>`);
          } else {
            for (let k = 1; k < physSpan; k++) {
              occupiedTd.add(`${physRow + k}:${wc}`);
            }
            const courseDivs = groupCells
              .map((gc) => {
                const lines = linesByCellId.get(gc.id) || [];
                return lines.length > 0
                  ? `<div class="course-item">${lines.map(escapeHtml).join('<br>')}</div>`
                  : '';
              })
              .filter(Boolean)
              .join('');
            const spanAttr = physSpan > 1 ? ` rowspan="${physSpan}"` : '';
            tds.push(`<td${spanAttr}>${courseDivs}</td>`);
          }
        } else {
          // Subsequent sub-row inside r (only emitted if previous sub-row wasn't rowspan)
          const groupCells = (cellsAt.get(`${r}:${wc}`) || []).filter(
            (gc) => gc.subRowIdx === sIdx
          );
          const courseDivs = groupCells
            .sort((a, b) => a.subColIdx - b.subColIdx)
            .map((gc) => {
              const lines = linesByCellId.get(gc.id) || [];
              return lines.length > 0
                ? `<div class="course-item">${lines.map(escapeHtml).join('<br>')}</div>`
                : '';
            })
            .filter(Boolean)
            .join('');
          tds.push(`<td>${courseDivs}</td>`);
        }
      }

      htmlRows.push(`<tr>${tds.join('')}</tr>`);
    }
  }

  return `<table>\n${htmlRows.join('\n')}\n</table>`;
}
