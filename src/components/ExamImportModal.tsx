import { useEffect, useRef, useState } from 'react';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import { isNativeImporterAvailable } from '@/services/nativeBridge';
import { compactExamSource, examKey, parseExamSource, recognizeExamFile, recognizeExams, validExam } from '@/services/examRecognition';
import { normalizeAiConfig } from '@/utils/timetableProfiles';

type Row = ReturnType<typeof parseExamSource>[number];

export function ExamImportModal({ onClose }: { onClose: () => void }) {
  const { state, pendingExtract, clearPendingExtract, launchJwxsImporter, saveExam, activeTimetable } = useApp();
  const [mode, setMode] = useState<'web' | 'local' | 'ai'>('web');
  const [url, setUrl] = useState(state.settings.jwxsUrl);
  const [source, setSource] = useState('');
  const [screenshot, setScreenshot] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const config = normalizeAiConfig(state.settings.ai);
  const aiReady = config.enabled && config.baseUrl && config.model && (config.apiKey || config.provider === 'custom');
  const received = useRef(pendingExtract);
  const currentAi = useRef({ config, aiReady });
  currentAi.current = { config, aiReady };
  const showResult = (exams: Row[], warning = '') => {
    setRows(exams);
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
  const importRows = () => {
    const seen = new Set(state.exams.filter(exam => !exam.isSample).map(examKey));
    let count = 0;
    for (const row of rows) {
      const key = examKey(row);
      if (seen.has(key)) continue;
      seen.add(key);
      saveExam({ ...row, id: `exam-${Date.now().toString(36)}-${count++}`, location: row.location || '待定', autoReminderMinutes: [1440, 120] });
    }
    if (!count) { setStatus('这些考试已存在。'); return; }
    onClose();
  };

  return <GlassDialog open onClose={onClose} title="识别考试" subtitle={`导入到「${activeTimetable.name}」`} maxWidthClass="w-[min(96vw,760px)]"
    footer={<button type="button" disabled={busy || !rows.length || !rows.every(validExam)}
      className="rounded-xl bg-blue-600 px-4 py-2 text-white disabled:opacity-50" onClick={importRows}>导入已校对的考试</button>}>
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
  </GlassDialog>;
}
