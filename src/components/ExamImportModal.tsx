import { useEffect, useRef, useState } from 'react';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import { isNativeImporterAvailable } from '@/services/nativeBridge';
import { compactExamSource, examKey, parseExamSource, recognizeExamFile, recognizeExams, validExam } from '@/services/examRecognition';
import { findSimilarExams, type ExamMatchCandidate } from '@/utils/duplicateDetection';
import { normalizeAiConfig } from '@/utils/timetableProfiles';

type Row = ReturnType<typeof parseExamSource>[number];

interface PendingImportEntry {
  row: Row;
  match: ExamMatchCandidate | null;
}

export function ExamImportModal({ onClose }: { onClose: () => void }) {
  const { state, pendingExtract, clearPendingExtract, launchJwxsImporter, saveExam, activeTimetable } = useApp();
  const [mode, setMode] = useState<'web' | 'local' | 'ai'>('web');
  const [url, setUrl] = useState(state.settings.jwxsUrl);
  const [source, setSource] = useState('');
  const [screenshot, setScreenshot] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingEntries, setPendingEntries] = useState<PendingImportEntry[] | null>(null);
  const config = normalizeAiConfig(state.settings.ai);
  const aiReady = config.enabled && config.baseUrl && config.model && (config.apiKey || config.provider === 'custom');
  const received = useRef(pendingExtract);
  const currentAi = useRef({ config, aiReady });
  currentAi.current = { config, aiReady };
  const showResult = (exams: Row[], warning = '') => {
    setRows(exams);
    setPendingEntries(null);
    setStatus([exams.length ? `识别到 ${exams.length} 场，请核对后导入。` : '未识别到考试，请试试 AI 或粘贴带日期和时间的考试名单。', warning].filter(Boolean).join(' '));
  };
  useEffect(() => {
    if (!pendingExtract || received.current === pendingExtract) return;
    received.current = pendingExtract;
    const raw = [...(pendingExtract.tablesHtml ?? []), pendingExtract.fallbackHtml].filter(Boolean).join('\n') || pendingExtract.rawText || '';
    const local = parseExamSource(raw);
    const fallback = local.length ? local : parseExamSource(pendingExtract.rawText ?? '');
    setSource(raw);
    setScreenshot(pendingExtract.pageScreenshotDataUrl ?? '');
    clearPendingExtract();
    if (pendingExtract.preferAi) {
      setMode('ai');
      if (!currentAi.current.aiReady) {
        showResult(fallback, '请先在设置中启用并配置 AI 服务。');
        return;
      }
      setBusy(true);
      setStatus('正在识别网页考试…');
      void recognizeExams({
        text: raw || pendingExtract.rawText || '',
        image: pendingExtract.pageScreenshotDataUrl,
      }, currentAi.current.config)
        .then(result => showResult(result.exams.length ? result.exams : fallback, result.warning))
        .catch(error => showResult(fallback, String(error)))
        .finally(() => setBusy(false));
      return;
    }
    showResult(fallback);
  }, [pendingExtract, clearPendingExtract]);
  const run = async (file?: File) => {
    setBusy(true);
    setStatus('正在识别…');
    try {
      if (file) {
        const result = await recognizeExamFile(file, mode === 'ai' ? config : undefined);
        showResult(result.exams, result.warning);
      } else if (mode === 'ai') {
        const hasSource = Boolean(source.trim());
        const keepScreenshot =
          Boolean(screenshot) &&
          (!hasSource ||
            (parseExamSource(source).length === 0 &&
              compactExamSource(source).trim().length < 200));
        const result = await recognizeExams(
          { text: source, image: keepScreenshot ? screenshot : undefined },
          config
        );
        showResult(result.exams, result.warning);
      } else showResult(parseExamSource(source));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  };
  const executeImport = (entries: PendingImportEntry[], strategy: 'replace' | 'keep_both' | 'skip_conflicts') => {
    let count = 0;
    const baseStamp = Date.now().toString(36);
    for (const entry of entries) {
      if (strategy === 'skip_conflicts' && entry.match) {
        continue;
      }
      const existingExam = strategy === 'replace' ? entry.match?.exam : undefined;
      saveExam({
        ...entry.row,
        id: existingExam?.id || `exam-${baseStamp}-${count}`,
        location: entry.row.location || '待定',
        autoReminderMinutes: existingExam?.autoReminderMinutes?.length
          ? existingExam.autoReminderMinutes
          : [1440, 120],
      });
      count += 1;
    }
    setPendingEntries(null);
    if (!count) {
      setStatus('没有需要新增的考试。');
      return;
    }
    onClose();
  };

  const importRows = () => {
    const seen = new Set<string>();
    const entries: PendingImportEntry[] = [];
    for (const row of rows) {
      const key = examKey(row);
      if (seen.has(key)) continue;
      seen.add(key);
      const candidates = findSimilarExams(row, state.exams);
      entries.push({ row, match: candidates[0] ?? null });
    }
    if (!entries.length) {
      setStatus('没有可导入的考试。');
      return;
    }
    if (entries.some(entry => entry.match !== null)) {
      setPendingEntries(entries);
      return;
    }
    executeImport(entries, 'keep_both');
  };

  const conflictEntries = pendingEntries?.filter(entry => entry.match !== null) ?? [];
  const cleanCount = pendingEntries ? pendingEntries.length - conflictEntries.length : 0;

  return <GlassDialog open onClose={onClose} title="识别考试" subtitle={`导入到「${activeTimetable.name}」`} maxWidthClass="w-[min(96vw,760px)]"
    footer={pendingEntries ? null : <button type="button" disabled={busy || !rows.length || !rows.every(validExam)}
      className="rounded-xl bg-blue-600 px-4 py-2 text-white disabled:opacity-50" onClick={importRows}>导入已校对的考试</button>}>
    {pendingEntries ? <div className="space-y-4">
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs space-y-1">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          检测到 {conflictEntries.length} 场与已有安排大致相同的考试
        </div>
        <p className="text-slate-700 dark:text-slate-300">
          你可以选择直接替换已有考试以更新考场/时间，或者全部保留两者（同时保留新旧两条记录）。
        </p>
      </div>
      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
        {conflictEntries.map((entry, idx) => (
          <div key={idx} className="rounded-2xl border border-slate-400/30 bg-white/45 dark:bg-white/5 p-3 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-900 dark:text-slate-100">新识别：{entry.row.title}</span>
              <span className="text-slate-600 dark:text-slate-300">
                {entry.row.date} {entry.row.startTime}–{entry.row.endTime} · {entry.row.location || '待定'}
              </span>
            </div>
            {entry.match && <div className="text-slate-600 dark:text-slate-400">
              已有记录：{entry.match.exam.title}（{entry.match.exam.date} {entry.match.exam.startTime}–{entry.match.exam.endTime} · {entry.match.exam.location}）
            </div>}
            {entry.match && <div className="flex flex-wrap gap-1">
              {entry.match.reasons.map(reason => (
                <span key={reason} className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/12 text-blue-700 dark:text-blue-300">
                  {reason}
                </span>
              ))}
            </div>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <button type="button" className="rounded-xl px-3.5 py-2 text-xs font-medium bg-slate-900/5 dark:bg-white/10"
          onClick={() => setPendingEntries(null)}>返回校对</button>
        <div className="flex flex-wrap gap-2">
          {cleanCount > 0 && (
            <button type="button" className="rounded-xl px-3.5 py-2 text-xs font-medium glass-pill"
              onClick={() => executeImport(pendingEntries, 'skip_conflicts')}>仅导入无冲突项 ({cleanCount})</button>
          )}
          <button type="button" className="rounded-xl px-3.5 py-2 text-xs font-semibold glass-pill"
            onClick={() => executeImport(pendingEntries, 'keep_both')}>全部保留两者</button>
          <button type="button" className="rounded-xl px-4 py-2 text-xs font-semibold bg-blue-600 text-white"
            onClick={() => executeImport(pendingEntries, 'replace')}>替换已有并导入</button>
        </div>
      </div>
    </div> : <>
    <div className="flex flex-wrap gap-2">
      {([['web', '网页识别'], ['local', '本地识别'], ['ai', 'AI 识别']] as const).map(([id, label]) =>
        <button key={id} type="button" disabled={busy} aria-pressed={mode === id}
          className="glass-pill px-3 py-1.5 aria-pressed:bg-blue-500/20" onClick={() => setMode(id)}>{label}</button>)}
    </div>
    {mode === 'web' && <div className="my-3 space-y-2">
      <p className="text-sm">打开教务网页，进入已加载的考试安排列表后，点击工具栏的「识别考试」。</p>
      <input aria-label="教务网址" type="url" className="glass-input w-full rounded-xl p-2" value={url} onChange={event => setUrl(event.target.value)} />
      <button type="button" className="glass-pill px-3 py-1.5 disabled:opacity-50" disabled={!isNativeImporterAvailable() || !url.trim()} onClick={() => void launchJwxsImporter(url.trim(), true).catch(error => setStatus(String(error)))}>打开教务网页</button>
    </div>}
    {mode !== 'web' && <label className="my-3 block space-y-1 text-sm">
      <span>上传 TXT、CSV、HTML、PDF 或图片</span>
      <input type="file" accept=".txt,.csv,.tsv,.html,.htm,.pdf,image/*" disabled={busy || (mode === 'ai' && !aiReady)} className="block max-w-full" onChange={event => {
        const file = event.target.files?.[0];
        if (file) void run(file);
        event.target.value = '';
      }} />
    </label>}
    <textarea aria-label="考试安排原文" value={source} onChange={event => setSource(event.target.value)} rows={4}
      className="glass-input mt-3 w-full rounded-xl p-2 text-sm" placeholder="粘贴原文，例如：高等数学 2026-12-20 09:00–11:00 教学楼302 座位12" />
    <button type="button" onClick={() => void run()} disabled={busy || (!source.trim() && !(mode === 'ai' && screenshot)) || (mode === 'ai' && !aiReady)}
      className="glass-pill my-2 px-3 py-1.5 disabled:opacity-50">识别当前内容</button>
    {mode === 'ai' && <p className="text-xs">{aiReady ? '考试资料会发送到设置中的 AI 服务。' : '请先在设置中启用并配置 AI 服务。'}</p>}
    <p role="status" className="my-2 whitespace-pre-wrap text-sm">{status}</p>
    {rows.map((row, index) => <fieldset key={index} className="my-2 grid grid-cols-2 gap-2 rounded-xl border border-slate-400/30 p-2">
      <legend className="px-1 text-sm">第 {index + 1} 场{!validExam(row) ? ' · 请补全有效日期和起止时间' : ''}</legend>
      {([['title', '考试名称', 'text'], ['date', '考试日期', 'date'], ['startTime', '开始时间', 'time'], ['endTime', '结束时间', 'time'], ['location', '考场', 'text'], ['seatNumber', '座位号', 'text']] as const).map(([key, label, type]) =>
        <label key={key} className="min-w-0 text-xs">{label}
          <input type={type} className="glass-input block w-full rounded-lg p-1.5" value={row[key] ?? ''} onChange={event => setRows(rows.map((current, i) => i === index ? { ...current, [key]: event.target.value } : current))} />
        </label>)}
      <button type="button" className="justify-self-start text-sm text-rose-600" onClick={() => setRows(rows.filter((_, i) => i !== index))}>移除此场</button>
    </fieldset>)}
    </>}
  </GlassDialog>;
}
