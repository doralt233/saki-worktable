import { cleanImportedCourseName, cleanImportedTeacherName } from '@/utils/scheduleImportLabels';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Eraser,
  FileCode2,
  FileText,
  FolderPlus,
  Globe,
  Layers,
  Loader2,
  Plus,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';
import { COURSE_COLOR_PALETTE } from '@/data/sampleData';
import {
  parseExtractedPayloadWithAi,
  parseScheduleFileWithAi,
  parseScheduleTextWithAi,
} from '@/services/aiScheduleService';
import {
  exportTextFile,
  getRuntimeEnv,
  isNativeImporterAvailable,
  shareTextFile,
} from '@/services/nativeBridge';
import type { Course, CourseSchedule } from '@/types/models';
import {
  parseExtractedPayload,
  parseScheduleHtml,
  parseScheduleIcs,
  parseWeekExpression,
  type ExtractedPayload,
  type ParseResult,
} from '@/utils/scheduleParser';
import {
  parseScheduleImageFile,
  parseSchedulePdfFile,
} from '@/utils/pdfScheduleParser';
import { formatSlotLabel, formatWeeksSummary } from '@/utils/scheduleResolver';
import { isSampleExam } from '@/utils/sampleFilter';
import { normalizeAiConfig } from '@/utils/timetableProfiles';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
}

interface EditableImportRow {
  uid: string;
  name: string;
  teacher: string;
  location: string;
  dayOfWeek: number;
  startSlot: number;
  endSlot: number;
  weekExpr: string;
  weeks: number[];
}

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const TCU_QIANGZHI_SAMPLE_HTML = `
<table>
  <tr>
    <th>节次/时间</th>
    <th>星期一</th>
    <th colspan="2">星期二</th>
    <th colspan="2">星期三</th>
    <th colspan="2">星期四</th>
    <th>星期五</th>
  </tr>
  <tr>
    <td rowspan="4">上午</td>
    <td>第一节(08:00-08:45)</td>
    <td rowspan="2"></td>
    <td rowspan="2" colspan="2">体育 (1)_06<br>杨斌*<br>4-17 周<br>1-2节<br>校本部操场风雨操场-羽毛球场</td>
    <td rowspan="2" colspan="2">思想道德与法治_01<br>张宏瑾*<br>4-13周<br>1-2节<br>校本部东配506</td>
    <td rowspan="2">建筑环境与能源应用专业导论_01<br>王宇* 李艳菊 曹为学 李军<br>（燃）<br>16-17周<br>1-2节<br>校本部西配403</td>
    <td rowspan="2">机械图学B (1)_03<br>童磊*<br>6-15周<br>1-2节<br>校本部东配204</td>
    <td rowspan="2">思想道德与法治_01<br>张宏瑾*<br>4-13周<br>1-2节<br>校本部东配506</td>
  </tr>
  <tr><td>第二节(08:50-09:35)</td></tr>
  <tr>
    <td>第三节(10:05-10:50)</td>
    <td rowspan="2">高等数学A (1)_16<br>尚为民*<br>4-15周<br>3-4节<br>校本部东配206</td>
    <td rowspan="2">建筑环境与能源应用专业导论_01<br>王宇* 李艳菊 曹为学 李军<br>（燃）<br>16-17周<br>3-4节<br>校本部西配403</td>
    <td rowspan="2">机械图学B (1)_03<br>童磊*<br>6-14周<br>3-4节<br>校本部东配204</td>
    <td rowspan="2" colspan="2">高等数学A (1)_16<br>尚为民*<br>4-15周<br>3-4节<br>校本部东配206</td>
    <td rowspan="2">工程化学_04<br>陈培丽*<br>8-11,14-15周<br>3-4节<br>校本部东配504</td>
    <td rowspan="2">工程化学_04<br>陈培丽*<br>12-13周<br>3-4节<br>校本部虚拟教室102</td>
    <td rowspan="2">高等数学A (1)_16<br>尚为民*<br>4-15周<br>3-4节<br>校本部东配206</td>
  </tr>
  <tr><td>第四节(10:55-11:40)</td></tr>
  <tr>
    <td rowspan="4">下午</td>
    <td>第五节(14:00-14:45)</td>
    <td rowspan="2">大学英语 (1)_42<br>张晓杰*<br>4-15 周<br>5-6节<br>校本部行知楼901</td>
    <td rowspan="2">工程化学_04<br>陈培丽*<br>8-11,14-15周<br>5-6节<br>校本部东配504</td>
    <td rowspan="2">工程化学_04<br>陈培丽*<br>12-13周<br>5-6节<br>校本部虚拟教室102</td>
    <td rowspan="2">大学英语 (1)_42<br>张晓杰*<br>4-5,7,9,11,13,15 周<br>5-6节<br>校本部行知楼901</td>
    <td rowspan="2">大学英语 (1)_42<br>张晓杰*<br>5-14周双周<br>5-6节<br>校本部文法楼301</td>
    <td rowspan="2">机械图学B (1)_03<br>童磊*<br>第15周<br>5-6节<br>校本部东配204</td>
    <td rowspan="2">健康教育_13<br>曹跃*<br>9-10周<br>5-6节<br>校本部现代教育中心B301</td>
    <td rowspan="2">心理健康教育_08<br>沙翠霞*<br>6-13周<br>5-6节<br>校本部西配103</td>
  </tr>
  <tr><td>第六节(14:50-15:35)</td></tr>
  <tr>
    <td>第七节(16:00-16:45)</td>
    <td rowspan="2">劳动教育理论_11<br>尹航*<br>第11周<br>7-8节<br>校本部西配203</td>
    <td rowspan="2" colspan="2"></td>
    <td rowspan="2" colspan="2"></td>
    <td rowspan="2" colspan="2"></td>
    <td></td>
  </tr>
  <tr><td>第八节(16:50-17:35)</td><td></td></tr>
</table>
`;

function buildDraftRows(parsed: ParseResult): EditableImportRow[] {
  const courseById = new Map(parsed.courses.map((c) => [c.id, c]));
  return parsed.schedules.map((s, idx) => {
    const course = courseById.get(s.courseId);
    const weeks = [...s.weeks].sort((a, b) => a - b);
    return {
      uid: `imp-row-${Date.now().toString(36)}-${idx}`,
      name: cleanImportedCourseName(course?.name ?? '') || '未命名课程',
      teacher: cleanImportedTeacherName(s.teacher || course?.teacher || ''),
      location: s.location || '',
      dayOfWeek: s.dayOfWeek,
      startSlot: s.startSlot,
      endSlot: s.endSlot,
      weekExpr: formatWeeksSummary(weeks),
      weeks,
    };
  });
}

export const ImportModal: React.FC<ImportModalProps> = ({ open, onClose }) => {
  const {
    state,
    activeTimetable,
    pendingExtract,
    clearPendingExtract,
    latestDiagnostic,
    clearDiagnostic,
    launchJwxsImporter,
    applyImportedSchedule,
    setActiveTab,
  } = useApp();

  const aiConfig = normalizeAiConfig(state.settings.ai);
  const isAiReady =
    aiConfig.enabled &&
    Boolean(aiConfig.baseUrl) &&
    Boolean(aiConfig.model) &&
    (Boolean(aiConfig.apiKey) || aiConfig.provider === 'custom');

  const [jwxsUrl, setJwxsUrl] = useState(state.settings.jwxsUrl);
  const [rawHtmlInput, setRawHtmlInput] = useState('');
  const [importMode, setImportMode] = useState<
    'clear_all' | 'replace_import' | 'merge'
  >('clear_all');
  const [targetTimetable, setTargetTimetable] = useState<'current' | 'new'>(
    'current'
  );
  const [newTimetableName, setNewTimetableName] = useState(
    () => `导入课表 ${new Date().toISOString().slice(5, 10)}`
  );
  const [previewResult, setPreviewResult] = useState<ParseResult | null>(null);
  const [draftRows, setDraftRows] = useState<EditableImportRow[]>([]);
  const [syncTimeSlots, setSyncTimeSlots] = useState(true);
  const [removeSampleExams, setRemoveSampleExams] = useState(true);
  const [showSlotDetails, setShowSlotDetails] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'browser' | 'pdf' | 'ai' | 'paste'>(
    'browser'
  );
  const [pdfParsing, setPdfParsing] = useState(false);
  const [pdfStatusMessage, setPdfStatusMessage] = useState('');
  const [pdfFileName, setPdfFileName] = useState('');
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [aiTextInput, setAiTextInput] = useState('');
  const [aiParsing, setAiParsing] = useState(false);
  const [aiStatusMessage, setAiStatusMessage] = useState('');
  const [aiFileName, setAiFileName] = useState('');
  const [aiError, setAiError] = useState('');
  const [isDraggingAi, setIsDraggingAi] = useState(false);
  const [lastImportSource, setLastImportSource] = useState<
    | { kind: 'text'; text: string }
    | { kind: 'file'; file: File }
    | null
  >(null);
  const [confirmError, setConfirmError] = useState('');
  const [diagnosticNotice, setDiagnosticNotice] = useState('');

  const htmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfFileInputRef = useRef<HTMLInputElement | null>(null);
  const aiFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastHandledExtractRef = useRef<ExtractedPayload | null>(null);
  const lastExtractedPayloadRef = useRef<ExtractedPayload | null>(null);
  const runtimeEnv = getRuntimeEnv();
  const isMobileEnv = runtimeEnv === 'capacitor-android';
  const nativeAvailable = isNativeImporterAvailable();
  const maxDraftSlot = draftRows.reduce(
    (m, r) => Math.max(m, r.startSlot, r.endSlot),
    12
  );
  const maxSlots = Math.min(
    24,
    Math.max(12, state.semester.timeSlots.length, maxDraftSlot)
  );
  const mergedPreviewSlots = [
    ...state.semester.timeSlots,
    ...(previewResult?.extractedTimeSlots ?? []).filter(
      (ext) => !state.semester.timeSlots.some((s) => s.index === ext.index)
    ),
  ];
  const preMorningOptions = mergedPreviewSlots
    .filter((s) => s.index <= 0)
    .sort((a, b) => a.index - b.index)
    .map((s) => ({ index: s.index, label: formatSlotLabel(s) }));
  const positiveExistingOptions = mergedPreviewSlots
    .filter((s) => s.index > 0)
    .map((s) => ({ index: s.index, label: formatSlotLabel(s) }));
  const missingNumericOptions = Array.from({ length: maxSlots }, (_, i) => i + 1)
    .filter((idx) => !mergedPreviewSlots.some((s) => s.index === idx))
    .map((idx) => ({ index: idx, label: `第${idx}节` }));
  const slotOptions = [
    ...preMorningOptions,
    ...positiveExistingOptions,
    ...missingNumericOptions,
  ];

  const sampleExamCount = useMemo(() => {
    const ids = new Set<string>();
    for (const ex of state.exams ?? []) {
      if (isSampleExam(ex)) ids.add(ex.id);
    }
    for (const tt of state.timetables ?? []) {
      for (const ex of tt.exams ?? []) {
        if (isSampleExam(ex)) ids.add(ex.id);
      }
    }
    return ids.size;
  }, [state.exams, state.timetables]);

  useEffect(() => {
    setJwxsUrl(state.settings.jwxsUrl);
  }, [state.settings.jwxsUrl]);

  useEffect(() => {
    if (
      latestDiagnostic &&
      (latestDiagnostic.sanitizedTablesHtml.length > 0 ||
        Boolean(latestDiagnostic.sanitizedApiJson))
    ) {
      const diagJson = JSON.stringify(latestDiagnostic);
      setLastImportSource({ kind: 'text', text: diagJson });
      const parsed = parseScheduleHtml(diagJson);
      if (parsed.schedules.length > 0) {
        applyParsePreview(parsed);
        setDiagnosticNotice(
          `已自动从脱敏快照识别出 ${parsed.schedules.length} 条排课，请在下方校对确认后导入（上方仍可保存或分享 JSON）`
        );
        return;
      }
    }
    setDiagnosticNotice('');
  }, [latestDiagnostic]);

  const applyParsePreview = (parsed: ParseResult) => {
    setPreviewResult(parsed);
    setDraftRows(buildDraftRows(parsed));
    setConfirmError('');
  };

  // Auto-parse when Electron/Android returns extracted HTML/AI payload
  useEffect(() => {
    if (!pendingExtract || lastHandledExtractRef.current === pendingExtract) return;
    lastHandledExtractRef.current = pendingExtract;
    lastExtractedPayloadRef.current = pendingExtract;

    const fallbackRaw = [
      ...(pendingExtract.tablesHtml ?? []),
      pendingExtract.fallbackHtml ?? '',
      pendingExtract.rawText ?? '',
    ]
      .filter(Boolean)
      .join('\n');
    if (fallbackRaw) {
      setLastImportSource({ kind: 'text', text: fallbackRaw });
    }

    if (pendingExtract.preferAi) {
      setActiveSubTab('ai');
      if (fallbackRaw) {
        setAiTextInput(fallbackRaw.slice(0, 50000));
      }
      if (!isAiReady) {
        const localFallback = parseExtractedPayload(pendingExtract);
        applyParsePreview(localFallback);
        setAiError(
          '已从内置浏览器抓取课表，但尚未启用或配置 AI 密钥；可前往「设置同步」配置后重跑，或直接使用下方本地识别结果'
        );
        return;
      }

      setAiParsing(true);
      setAiError('');
      setAiStatusMessage(`正在调用 AI (${aiConfig.model}) 识别内置浏览器课表...`);
      void parseExtractedPayloadWithAi(pendingExtract, {
        aiConfig,
        totalWeeks: state.semester.totalWeeks,
        onProgress: (msg) => setAiStatusMessage(msg),
      })
        .then((parsed) => {
          applyParsePreview(parsed);
        })
        .catch((err) => {
          setAiError(
            `AI 课表识别失败：${err instanceof Error ? err.message : '请求异常'}（已保留下方本地尝试识别结果）`
          );
          const localFallback = parseExtractedPayload(pendingExtract);
          applyParsePreview(localFallback);
        })
        .finally(() => {
          setAiParsing(false);
          setAiStatusMessage('');
        });
      return;
    }

    const parsed = parseExtractedPayload(pendingExtract);
    applyParsePreview(parsed);
  }, [pendingExtract, isAiReady, aiConfig, state.semester.totalWeeks]);

  const handleParsePaste = () => {
    setLastImportSource({ kind: 'text', text: rawHtmlInput });
    const isIcsPaste =
      /BEGIN:VCALENDAR/i.test(rawHtmlInput) &&
      /BEGIN:VEVENT/i.test(rawHtmlInput);
    const parsed = isIcsPaste
      ? parseScheduleIcs(rawHtmlInput, state.semester)
      : parseScheduleHtml(rawHtmlInput);
    applyParsePreview(parsed);
  };

  const handleTrySample = () => {
    const parsed = parseScheduleHtml(TCU_QIANGZHI_SAMPLE_HTML);
    applyParsePreview(parsed);
  };

  const updateRow = (
    uid: string,
    patch: Partial<Omit<EditableImportRow, 'uid'>>
  ) => {
    setConfirmError('');
    setDraftRows((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const next = { ...row, ...patch };
        if (patch.weekExpr !== undefined) {
          const trimmed = patch.weekExpr.trim();
          next.weeks = trimmed
            ? parseWeekExpression(trimmed, state.semester.totalWeeks)
            : [];
        }
        return next;
      })
    );
  };

  const addBlankRow = () => {
    setConfirmError('');
    setDraftRows((prev) => [
      ...prev,
      {
        uid: `imp-row-manual-${Date.now().toString(36)}`,
        name: '新课程',
        teacher: '待定',
        location: '待定教室',
        dayOfWeek: 1,
        startSlot: 1,
        endSlot: 2,
        weekExpr: '1-16周',
        weeks: Array.from({ length: 16 }, (_, i) => i + 1),
      },
    ]);
  };

  const removeRow = (uid: string) => {
    setConfirmError('');
    setDraftRows((prev) => prev.filter((r) => r.uid !== uid));
  };

  const distinctCoursesCount = new Set(
    draftRows.map((r) => r.name.trim()).filter(Boolean)
  ).size;

  const processLocalImportFile = async (file: File) => {
    setPdfParsing(true);
    setPdfStatusMessage(`正在读取 ${file.name}...`);
    setPdfFileName(file.name);
    setLastImportSource({ kind: 'file', file });
    setConfirmError('');
    try {
      const lower = file.name.toLowerCase();
      const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
      const isImage =
        /\.(png|jpe?g|webp|bmp)$/.test(lower) ||
        file.type.startsWith('image/');

      if (isPdf) {
        const parsed = await parseSchedulePdfFile(file, (msg) =>
          setPdfStatusMessage(msg)
        );
        applyParsePreview(parsed);
        return;
      }

      if (isImage) {
        const parsed = await parseScheduleImageFile(file, (msg) =>
          setPdfStatusMessage(msg)
        );
        applyParsePreview(parsed);
        return;
      }

      // Text / ICS / HTML / JSON snapshot import (e.g. saved ".ics", "本学期课程表.html", "jwxs-diagnostic-snapshot.json")
      const text = await file.text();
      if (text.length <= 450000) {
        setRawHtmlInput(text);
      }
      const isIcs =
        lower.endsWith('.ics') ||
        file.type === 'text/calendar' ||
        (/BEGIN:VCALENDAR/i.test(text) && /BEGIN:VEVENT/i.test(text));
      const parsed = isIcs
        ? parseScheduleIcs(text, state.semester)
        : parseScheduleHtml(text);
      applyParsePreview(parsed);
    } catch (err) {
      setConfirmError(
        `读取或解析本地文件失败（${err instanceof Error ? err.message : '未知错误'}），请确认选择的是 .pdf / .ics / .html / .json / .txt 或课表截图`
      );
    } finally {
      setPdfParsing(false);
      setPdfStatusMessage('');
    }
  };

  const processAiImportFile = async (file: File) => {
    if (!isAiReady) {
      setAiError('请先在「设置同步」中启用 AI 总结并配置 API 密钥与模型');
      return;
    }
    setAiParsing(true);
    setAiError('');
    setAiFileName(file.name);
    setAiStatusMessage(`正在准备 ${file.name}...`);
    setLastImportSource({ kind: 'file', file });
    try {
      const parsed = await parseScheduleFileWithAi(file, {
        aiConfig,
        totalWeeks: state.semester.totalWeeks,
        onProgress: (msg) => setAiStatusMessage(msg),
      });
      applyParsePreview(parsed);
    } catch (err) {
      setAiError(
        `AI 课表识别失败：${err instanceof Error ? err.message : '请求异常'}`
      );
    } finally {
      setAiParsing(false);
      setAiStatusMessage('');
    }
  };

  const handleAiParseText = async (overrideText?: string) => {
    const raw = (overrideText ?? aiTextInput).trim();
    if (!raw) {
      setAiError('请先粘贴需要识别的课表文本、HTML 源码或 JSON 数据，或直接上传截图/PDF');
      return;
    }
    if (!isAiReady) {
      setAiError('请先在「设置同步」中启用 AI 总结并配置 API 密钥与模型');
      return;
    }
    setAiParsing(true);
    setAiError('');
    setAiStatusMessage(`正在调用 AI (${aiConfig.model}) 解析课表...`);
    setLastImportSource({ kind: 'text', text: raw });
    try {
      const parsed = await parseScheduleTextWithAi(raw, {
        aiConfig,
        totalWeeks: state.semester.totalWeeks,
        onProgress: (msg) => setAiStatusMessage(msg),
      });
      applyParsePreview(parsed);
    } catch (err) {
      setAiError(
        `AI 课表识别失败：${err instanceof Error ? err.message : '请求异常'}`
      );
    } finally {
      setAiParsing(false);
      setAiStatusMessage('');
    }
  };

  const handleFallbackToAiFromPreview = async () => {
    if (!isAiReady) {
      setConfirmError('尚未配置或启用 AI 接口，请先前往「设置同步」填写 API 密钥与模型');
      return;
    }
    if (lastExtractedPayloadRef.current && previewResult?.strategyUsed !== 'pdf_ocr') {
      setAiParsing(true);
      setAiError('');
      setAiStatusMessage(`正在调用 AI (${aiConfig.model}) 解析内置浏览器课表...`);
      try {
        const parsed = await parseExtractedPayloadWithAi(lastExtractedPayloadRef.current, {
          aiConfig,
          totalWeeks: state.semester.totalWeeks,
          onProgress: (msg) => setAiStatusMessage(msg),
        });
        applyParsePreview(parsed);
        return;
      } catch (err) {
        setConfirmError(
          `AI 深度识别失败：${err instanceof Error ? err.message : '请求异常'}`
        );
      } finally {
        setAiParsing(false);
        setAiStatusMessage('');
      }
      return;
    }
    if (!lastImportSource) return;
    if (lastImportSource.kind === 'file') {
      await processAiImportFile(lastImportSource.file);
    } else {
      setAiTextInput(lastImportSource.text.slice(0, 50000));
      await handleAiParseText(lastImportSource.text);
    }
  };

  const handlePdfInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processLocalImportFile(file);
  };

  const handleHtmlFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processLocalImportFile(file);
  };

  const handleConfirmImport = () => {
    const validRows = draftRows.filter((r) => r.name.trim().length > 0);
    if (validRows.length === 0) {
      setConfirmError('请至少保留一条课程名称不为空的排课记录');
      return;
    }

    const emptyWeekRow = validRows.find((r) => r.weeks.length === 0);
    if (emptyWeekRow) {
      setConfirmError(
        `课程「${emptyWeekRow.name}」的周次表达式未识别出有效周数，请填写如 1-16周 或 5-14双周`
      );
      return;
    }

    if (targetTimetable === 'new' && !newTimetableName.trim()) {
      setConfirmError('请输入新建课表的名称');
      return;
    }

    const courseMap = new Map<string, Course>();
    const schedules: CourseSchedule[] = [];
    const stamp = Date.now().toString(36);

    validRows.forEach((row, idx) => {
      const courseName = row.name.trim();
      let course = courseMap.get(courseName);
      if (!course) {
        const colorToken =
          COURSE_COLOR_PALETTE[courseMap.size % COURSE_COLOR_PALETTE.length];
        course = {
          id: `c-imp-${stamp}-${courseMap.size}`,
          name: courseName,
          teacher: row.teacher.trim() || '未知教师',
          color: colorToken.id,
          source: 'tcu_import',
        };
        courseMap.set(courseName, course);
      }

      const startSlot = Math.min(row.startSlot, row.endSlot);
      const endSlot = Math.max(row.startSlot, row.endSlot);

      schedules.push({
        id: `s-imp-${stamp}-${idx}`,
        courseId: course.id,
        dayOfWeek: row.dayOfWeek,
        startSlot,
        endSlot,
        location: row.location.trim() || '待定教室',
        teacher: row.teacher.trim() || course.teacher,
        weeks: [...row.weeks].sort((a, b) => a - b),
      });
    });

    applyImportedSchedule(Array.from(courseMap.values()), schedules, {
      mode: importMode,
      targetTimetable,
      newTimetableName: newTimetableName.trim(),
      extractedTimeSlots: syncTimeSlots
        ? previewResult?.extractedTimeSlots
        : undefined,
      removeSampleExams,
    });
    clearPendingExtract();
    setPreviewResult(null);
    setDraftRows([]);
    setConfirmError('');
    onClose();
  };

  const handleParseDiagnostic = () => {
    if (!latestDiagnostic) return;
    const json = JSON.stringify(latestDiagnostic);
    const parsed = parseScheduleHtml(json);
    applyParsePreview(parsed);
    setDiagnosticNotice(
      parsed.schedules.length > 0
        ? `已从脱敏快照直接识别出 ${parsed.schedules.length} 条排课，请在下方预览确认后导入`
        : '暂未能从该快照表格直接解析出课程，可先保存 JSON 并在「源码 / 文本」中检查或导出反馈'
    );
  };

  const handleExportDiagnostic = async () => {
    if (!latestDiagnostic) return;
    const res = await exportTextFile({
      defaultName: 'jwxs-diagnostic-snapshot.json',
      content: JSON.stringify(latestDiagnostic, null, 2),
      mimeType: 'application/json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.ok) {
      setDiagnosticNotice(
        `已保存至：${res.displayPath || res.filePath || 'jwxs-diagnostic-snapshot.json'}（可在「PDF 导入」或「源码 / 文本」重新导入）`
      );
    } else if (!res.canceled) {
      setDiagnosticNotice(res.error ? `保存失败：${res.error}` : '保存文件失败');
    }
  };

  const handleShareDiagnostic = async () => {
    if (!latestDiagnostic) return;
    const res = await shareTextFile({
      defaultName: 'jwxs-diagnostic-snapshot.json',
      content: JSON.stringify(latestDiagnostic, null, 2),
      mimeType: 'application/json',
    });
    if (!res.ok) {
      setDiagnosticNotice(res.error ? `分享失败：${res.error}` : '分享文件失败');
    }
  };

  return (
    <GlassDialog
      open={open}
      onClose={() => {
        clearPendingExtract();
        onClose();
      }}
      title="教务网页课表导入"
      subtitle="内置直连浏览器登录教务系统，确认写入前可自由修改每一条识别结果"
      maxWidthClass="w-[min(96vw,900px)]"
      footer={
        previewResult ? (
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPreviewResult(null);
                setDraftRows([]);
                setConfirmError('');
              }}
              className="px-4 py-2 rounded-2xl text-xs bg-slate-900/5 dark:bg-white/10"
            >
              放弃本次预览
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={draftRows.length === 0}
              className="px-5 py-2 rounded-2xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white shadow-md shadow-emerald-500/25 disabled:opacity-50"
            >
              {targetTimetable === 'new'
                ? `创建课表「${newTimetableName.trim() || '新课表'}」并写入`
                : importMode === 'clear_all'
                  ? '清空当前并写入课表'
                  : '确认写入当前课表'}
            </button>
          </div>
        ) : undefined
      }
    >
      <div
        className="space-y-4"
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={async (e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDraggingPdf(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) {
            await processLocalImportFile(dropped);
          }
        }}
      >
        {/* Diagnostic Snapshot Banner */}
        {latestDiagnostic && (
          <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-500/25 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-amber-800 dark:text-amber-200">
                <div className="font-semibold flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4" />
                  已捕获教务页脱敏结构快照（共 {latestDiagnostic.sanitizedTablesHtml.length} 张表格）
                </div>
                <div className="opacity-80 mt-0.5">
                  已自动屏蔽学号与姓名等敏感字段，可直接识别或保存为 JSON 稍后导入。
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleParseDiagnostic}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-500 text-white hover:bg-blue-600"
                >
                  直接识别此快照
                </button>
                <button
                  type="button"
                  onClick={handleExportDiagnostic}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 text-white hover:bg-amber-600"
                >
                  保存快照 JSON
                </button>
                {isMobileEnv && (
                  <button
                    type="button"
                    onClick={handleShareDiagnostic}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 text-white hover:bg-emerald-600"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    分享 JSON
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearDiagnostic}
                  className="px-2.5 py-1.5 rounded-xl text-xs bg-white/50 dark:bg-white/10"
                >
                  忽略
                </button>
              </div>
            </div>
            {diagnosticNotice && (
              <div className="text-xs text-amber-900 dark:text-amber-100 bg-white/45 dark:bg-black/20 rounded-xl px-2.5 py-1.5">
                {diagnosticNotice}
              </div>
            )}
          </div>
        )}

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-900/5 dark:bg-white/10">
          <button
            type="button"
            onClick={() => setActiveSubTab('browser')}
            className={`min-w-0 py-2 px-1.5 sm:px-2 rounded-xl text-[0.6875rem] sm:text-xs font-semibold flex items-center justify-center gap-1 text-center leading-tight transition-all ${
              activeSubTab === 'browser'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">内置浏览器</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('pdf')}
            className={`min-w-0 py-2 px-1.5 sm:px-2 rounded-xl text-[0.6875rem] sm:text-xs font-semibold flex items-center justify-center gap-1 text-center leading-tight transition-all ${
              activeSubTab === 'pdf'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">PDF / 图片</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('ai')}
            className={`min-w-0 py-2 px-1.5 sm:px-2 rounded-xl text-[0.6875rem] sm:text-xs font-semibold flex items-center justify-center gap-1 text-center leading-tight transition-all ${
              activeSubTab === 'ai'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-indigo-600 dark:text-indigo-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Bot className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">AI 识别</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('paste')}
            className={`min-w-0 py-2 px-1.5 sm:px-2 rounded-xl text-[0.6875rem] sm:text-xs font-semibold flex items-center justify-center gap-1 text-center leading-tight transition-all ${
              activeSubTab === 'paste'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">源码 / 文本</span>
          </button>
        </div>

        {activeSubTab === 'browser' ? (
          <div className="p-4 rounded-2xl bg-white/50 dark:bg-white/5 border border-slate-900/5 dark:border-white/10 space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">
                教务系统入口地址（默认天津城建大学直连地址，也可修改为任意高校教务网址）
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={jwxsUrl}
                  onChange={(e) => setJwxsUrl(e.target.value)}
                  className="glass-input flex-1 rounded-2xl px-3.5 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => launchJwxsImporter(jwxsUrl)}
                  disabled={!nativeAvailable}
                  className="px-4 py-2 rounded-2xl text-sm font-semibold bg-blue-500 text-white shadow-md shadow-blue-500/25 hover:bg-blue-600 disabled:opacity-50 whitespace-nowrap"
                >
                  {nativeAvailable ? '打开内置网页登录' : '需在桌面/安卓端运行'}
                </button>
              </div>
              {!nativeAvailable && (
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-1.5">
                  当前为纯浏览器预览环境，受限于浏览器跨域策略，请切换到「PDF 导入」或「源码 / 文本」，或使用桌面端 / Android App 启动内置网页。
                </p>
              )}
            </div>

            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-decimal list-inside leading-relaxed">
              <li>点击「打开内置网页登录」，在弹出的应用内浏览器完成统一认证与验证码登录。</li>
              <li>进入教务系统中的 <strong>「我的课表 / 学期理论课表」</strong>（表格或列表视图均可）。</li>
              <li>点击顶部<strong>「本地识别 / 识别并导入课表」</strong>由离线引擎极速提取；也可直接点击<strong>「AI 识别」</strong>，由 AI（页面纯图时自动截屏）智能解析课表。</li>
              <li>若前两种方式均未成功，可点击<strong>「脱敏快照」</strong>或<strong>「导出 HTML」</strong>保存文件后离线导入或转交 AI 解析。</li>
            </ol>
          </div>
        ) : activeSubTab === 'pdf' ? (
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingPdf(true);
              }}
              onDragLeave={() => setIsDraggingPdf(false)}
              onDrop={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingPdf(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) {
                  await processLocalImportFile(dropped);
                }
              }}
              onClick={() => {
                if (!pdfParsing) pdfFileInputRef.current?.click();
              }}
              className={`p-5 rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center space-y-2 ${
                isDraggingPdf
                  ? 'border-blue-500 bg-blue-500/12'
                  : 'border-slate-900/15 dark:border-white/20 bg-white/50 dark:bg-white/5 hover:border-blue-500/60'
              }`}
            >
              <input
                ref={pdfFileInputRef}
                type="file"
                accept={
                  isMobileEnv
                    ? '*/*'
                    : '.pdf,.ics,.html,.htm,.json,.txt,.png,.jpg,.jpeg,.webp,application/pdf,text/calendar,text/html,application/json,text/plain,image/png,image/jpeg,image/webp'
                }
                onChange={handlePdfInputChange}
                className="hidden"
              />
              <div className="w-10 h-10 rounded-2xl bg-blue-500/15 text-blue-600 dark:text-sky-300 flex items-center justify-center mx-auto">
                {pdfParsing ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <FileText className="w-5 h-5" />
                )}
              </div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {pdfParsing
                  ? pdfStatusMessage || `正在离线解析 ${pdfFileName || '文件'}...`
                  : pdfFileName
                    ? `已选择：${pdfFileName}（点击或拖入重新导入）`
                    : '点击选择（或直接拖入）课表 PDF / .ics / .html / .json / 截图'}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-xl mx-auto leading-relaxed">
                支持教务系统导出的 PDF（文字型 & 图片型）、本应用或外部日历导出的 .ics 课表文件、保存的课表网页（.html）、脱敏快照/接口 JSON 以及高清课表截图，全本地离线解析并支持 13~24 节次与并排重课。
              </p>
            </div>
            {confirmError && !previewResult && (
              <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2">
                {confirmError}
              </div>
            )}
          </div>
        ) : activeSubTab === 'ai' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-indigo-500/8 dark:bg-indigo-500/12 border border-indigo-500/20 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
                <Bot className="w-4 h-4 shrink-0" />
                <span>AI 课表智能解析（支持截图识图 / PDF / 网页源码 / 任意文本）</span>
              </div>
              {isAiReady ? (
                <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                  已就绪：{aiConfig.model}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setActiveTab('settings');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-200 font-semibold hover:bg-amber-500/25"
                >
                  <Settings className="w-3.5 h-3.5" />
                  去设置配置 AI 密钥
                </button>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingAi(true);
              }}
              onDragLeave={() => setIsDraggingAi(false)}
              onDrop={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingAi(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) {
                  await processAiImportFile(dropped);
                }
              }}
              onClick={() => {
                if (!aiParsing) aiFileInputRef.current?.click();
              }}
              className={`p-4 rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center space-y-1.5 ${
                isDraggingAi
                  ? 'border-indigo-500 bg-indigo-500/12'
                  : 'border-slate-900/15 dark:border-white/20 bg-white/50 dark:bg-white/5 hover:border-indigo-500/60'
              }`}
            >
              <input
                ref={aiFileInputRef}
                type="file"
                accept={
                  isMobileEnv
                    ? '*/*'
                    : '.png,.jpg,.jpeg,.webp,.pdf,.html,.htm,.json,.ics,.txt,image/*,application/pdf,text/html,application/json,text/calendar,text/plain'
                }
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) await processAiImportFile(file);
                }}
                className="hidden"
              />
              <div className="w-9 h-9 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center mx-auto">
                {aiParsing ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Sparkles className="w-5 h-5" />
                )}
              </div>
              <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100">
                {aiParsing
                  ? aiStatusMessage || `正在通过 AI 解析 ${aiFileName || '课表'}...`
                  : aiFileName
                    ? `已选文件：${aiFileName}（点击或拖入重新 AI 识别）`
                    : '点击上传（或拖入）课表截图 / PDF / HTML / 文本文件由 AI 识别'}
              </div>
              <p className="text-[0.6875rem] text-slate-600 dark:text-slate-300 max-w-xl mx-auto leading-relaxed">
                视觉模型（如 deepseek-flash、gpt-6-luna、gemini-4-hydrogen）可直接识图；若当前模型仅支持纯文本，会自动先用本地 OCR 抽字再交由 AI 整理排课。
              </p>
            </div>

            <textarea
              rows={4}
              value={aiTextInput}
              onChange={(e) => setAiTextInput(e.target.value)}
              placeholder="或者直接粘贴混乱格式的课表文字、教务 HTML / JSON、截图 OCR 文字，交给 AI 自动整理..."
              className="glass-input w-full rounded-2xl p-3 text-xs leading-relaxed"
            />

            {aiError && (
              <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{aiError}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={aiParsing}
                onClick={() => void handleAiParseText()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-semibold bg-indigo-500 hover:bg-indigo-600 text-white shadow-sm disabled:opacity-60"
              >
                {aiParsing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Bot className="w-3.5 h-3.5" />
                )}
                {aiParsing ? 'AI 正在解析课表...' : 'AI 智能识别课表'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="p-3 rounded-2xl bg-blue-500/8 dark:bg-sky-500/10 border border-blue-500/20 text-xs text-slate-700 dark:text-slate-300 space-y-1.5 leading-relaxed">
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {isMobileEnv
                  ? '手机端获取课表 HTML / 文本操作指南'
                  : '桌面端获取课表 HTML / 文本操作指南'}
              </div>
              {isMobileEnv ? (
                <ol className="list-decimal list-inside space-y-1">
                  <li>
                    <strong>最省事：</strong>推荐优先使用「内置浏览器」或教务系统导出后用「PDF 导入」。
                  </li>
                  <li>
                    <strong>手机浏览器复制源码：</strong>在 Chrome / Edge / Via / 夸克 打开教务课表页 → 在地址栏网址最前加上{' '}
                    <code className="px-1 py-0.5 rounded bg-slate-900/10 dark:bg-white/15 font-mono">
                      view-source:
                    </code>{' '}
                    访问（或菜单选「查看源码」），全选复制后粘贴到下方。
                  </li>
                  <li>
                    <strong>直接粘贴纯文本或上传文件：</strong>也可全选复制课表文字粘贴到下方，或点击「读取 .html / .pdf 文件」直接解析。
                  </li>
                </ol>
              ) : (
                <ol className="list-decimal list-inside space-y-1">
                  <li>
                    <strong>最省事：</strong>推荐优先使用「内置浏览器」一键提取，或直接用「PDF 导入」。
                  </li>
                  <li>
                    <strong>开发者工具复制：</strong>在电脑浏览器打开教务课表页 → 按{' '}
                    <code className="px-1 py-0.5 rounded bg-slate-900/10 dark:bg-white/15 font-mono">
                      F12
                    </code>{' '}
                    打开元素面板 → 右键{' '}
                    <code className="px-1 py-0.5 rounded bg-slate-900/10 dark:bg-white/15 font-mono">
                      &lt;table&gt;
                    </code>{' '}
                    或{' '}
                    <code className="px-1 py-0.5 rounded bg-slate-900/10 dark:bg-white/15 font-mono">
                      &lt;body&gt;
                    </code>{' '}
                    选择「Copy outerHTML」并粘贴至下方。
                  </li>
                  <li>
                    <strong>另存为网页直读：</strong>在电脑浏览器按{' '}
                    <code className="px-1 py-0.5 rounded bg-slate-900/10 dark:bg-white/15 font-mono">
                      Ctrl + S
                    </code>{' '}
                    保存为 <code className="px-1 py-0.5 rounded bg-slate-900/10 dark:bg-white/15 font-mono">.html</code> 或直接选中页面文本复制粘贴到下方。
                  </li>
                </ol>
              )}
            </div>
            <textarea
              rows={4}
              value={rawHtmlInput}
              onChange={(e) => setRawHtmlInput(e.target.value)}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) {
                  await processLocalImportFile(dropped);
                }
              }}
              placeholder="在此粘贴（或直接拖入）.ics 日历文件、.html 网页文件、.json 快照/接口数据、EAMS 脚本或纯文本课表..."
              className="glass-input w-full rounded-2xl p-3 text-xs font-mono"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => htmlFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25"
                >
                  <Upload className="w-3.5 h-3.5" />
                  读取 .ics / .html / .json / .pdf
                </button>
                <input
                  ref={htmlFileInputRef}
                  type="file"
                  accept=".ics,.html,.htm,.txt,.json,.pdf,.png,.jpg,.jpeg,text/calendar,text/html,text/plain,application/json,application/pdf,image/*,*/*"
                  onChange={handleHtmlFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={handleTrySample}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  加载天城大样例
                </button>
              </div>
              <button
                type="button"
                onClick={handleParsePaste}
                className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-blue-500 text-white"
              >
                智能解析内容
              </button>
            </div>
          </div>
        )}

        {/* Editable Preview & Verification Result */}
        {previewResult && (
          <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 bg-white/65 dark:bg-slate-900/55 p-2.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {draftRows.length > 0 ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span className="text-sm font-semibold">
                  {draftRows.length > 0
                    ? `识别完成：当前共 ${distinctCoursesCount} 门课程，${draftRows.length} 条排课（引擎：${previewResult.strategyUsed}）`
                    : '未解析到有效课程，可手动补充或重新抓取'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {lastImportSource &&
                  previewResult.strategyUsed !== 'ai' &&
                  previewResult.strategyUsed !== 'ai_vision' && (
                    <button
                      type="button"
                      disabled={aiParsing}
                      onClick={() => void handleFallbackToAiFromPreview()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-60"
                    >
                      {aiParsing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Bot className="w-3.5 h-3.5" />
                      )}
                      {aiParsing ? 'AI 识别中...' : '改用 AI 深度识别'}
                    </button>
                  )}
                <button
                  type="button"
                  onClick={addBlankRow}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
                >
                  <Plus className="w-3.5 h-3.5" />
                  手动补充一条
                </button>
              </div>
            </div>

            {previewResult.warnings.length > 0 && (
              <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 rounded-xl p-2.5 space-y-1">
                {previewResult.warnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            {previewResult.extractedTimeSlots &&
              previewResult.extractedTimeSlots.length > 0 && (
                <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-blue-700 dark:text-blue-300">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        自动识别到{' '}
                        <strong>
                          {previewResult.extractedTimeSlots.length} 节
                        </strong>
                        上课时间（
                        {formatSlotLabel(previewResult.extractedTimeSlots[0])}{' '}
                        {previewResult.extractedTimeSlots[0].start ||
                        previewResult.extractedTimeSlots[0].end
                          ? `${previewResult.extractedTimeSlots[0].start}-${previewResult.extractedTimeSlots[0].end}`
                          : '未标时间'}
                        等）
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowSlotDetails((v) => !v)}
                        className="underline font-medium opacity-85 hover:opacity-100"
                      >
                        {showSlotDetails ? '收起明细' : '查看明细'}
                      </button>
                    </div>
                    <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncTimeSlots}
                        onChange={(e) => setSyncTimeSlots(e.target.checked)}
                      />
                      同步为目标课表的作息时间
                    </label>
                  </div>
                  {showSlotDetails && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {previewResult.extractedTimeSlots.map((slot) => (
                        <span
                          key={slot.index}
                          className="px-2 py-0.5 rounded-lg bg-white/75 dark:bg-slate-800/75 text-slate-700 dark:text-slate-200 tabular-nums"
                        >
                          {formatSlotLabel(slot)}{' '}
                          {slot.start || slot.end
                            ? `${slot.start}-${slot.end}`
                            : '未标时间'}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

            {/* Interactive Editable Rows */}
            {draftRows.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  以下排课均可直接点击修改（课程名、教师、教室、星期、节次、周次），调整无误后再写入课表：
                </div>
                <div className="space-y-2">
                  {draftRows.map((row) => {
                    const invalidWeeks = row.weeks.length === 0;
                    return (
                      <div
                        key={row.uid}
                        className="rounded-xl p-2 sm:p-2.5 border border-slate-900/10 dark:border-white/10 bg-white/80 dark:bg-slate-800/60 space-y-1.5 sm:space-y-2"
                      >
                        <div className="grid grid-cols-12 gap-1.5 sm:gap-2 items-center">
                          <div className="col-span-10 sm:col-span-4 min-w-0">
                            <input
                              type="text"
                              value={row.name}
                              onChange={(e) =>
                                updateRow(row.uid, { name: e.target.value })
                              }
                              aria-label="课程名称"
                              placeholder="课程名称"
                              className="glass-input w-full min-w-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                            />
                          </div>
                          <div className="col-span-6 sm:col-span-3 min-w-0 order-3 sm:order-2">
                            <input
                              type="text"
                              value={row.teacher}
                              onChange={(e) =>
                                updateRow(row.uid, { teacher: e.target.value })
                              }
                              aria-label="任课教师"
                              placeholder="任课教师"
                              className="glass-input w-full min-w-0 rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div className="col-span-6 sm:col-span-4 min-w-0 order-4 sm:order-3">
                            <input
                              type="text"
                              value={row.location}
                              onChange={(e) =>
                                updateRow(row.uid, { location: e.target.value })
                              }
                              aria-label="上课地点"
                              placeholder="上课教室/地点"
                              className="glass-input w-full min-w-0 rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div className="col-span-2 sm:col-span-1 flex justify-end order-2 sm:order-4">
                            <button
                              type="button"
                              onClick={() => removeRow(row.uid)}
                              aria-label="删除此条排课"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 sm:grid-cols-12 gap-1.5 sm:gap-2 items-center text-xs">
                          <div className="col-span-1 sm:col-span-3 min-w-0">
                            <select
                              value={row.dayOfWeek}
                              onChange={(e) =>
                                updateRow(row.uid, {
                                  dayOfWeek: Number(e.target.value),
                                })
                              }
                              aria-label="星期"
                              className="glass-input w-full min-w-0 rounded-lg px-1.5 sm:px-2 py-1.5 text-xs"
                            >
                              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                                <option key={d} value={d}>
                                  {WEEKDAY_NAMES[d]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-1 sm:col-span-2 min-w-0">
                            <select
                              value={row.startSlot}
                              onChange={(e) =>
                                updateRow(row.uid, {
                                  startSlot: Number(e.target.value),
                                })
                              }
                              aria-label="开始节次"
                              className="glass-input w-full min-w-0 rounded-lg px-1.5 sm:px-2 py-1.5 text-xs"
                            >
                              {slotOptions.map((opt) => (
                                <option key={opt.index} value={opt.index}>
                                  起:{opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-1 sm:col-span-2 min-w-0">
                            <select
                              value={row.endSlot}
                              onChange={(e) =>
                                updateRow(row.uid, {
                                  endSlot: Number(e.target.value),
                                })
                              }
                              aria-label="结束节次"
                              className="glass-input w-full min-w-0 rounded-lg px-1.5 sm:px-2 py-1.5 text-xs"
                            >
                              {slotOptions.map((opt) => (
                                <option key={opt.index} value={opt.index}>
                                  止:{opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-3 sm:col-span-5 flex items-center gap-1.5 min-w-0">
                            <input
                              type="text"
                              value={row.weekExpr}
                              onChange={(e) =>
                                updateRow(row.uid, { weekExpr: e.target.value })
                              }
                              aria-label="上课周次"
                              placeholder="如 1-16周 或 5-14双周"
                              className={`glass-input flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-xs ${
                                invalidWeeks ? 'border-rose-500 ring-1 ring-rose-500/40' : ''
                              }`}
                            />
                            <span
                              className={`shrink-0 text-[0.6875rem] px-2 py-0.5 rounded-full whitespace-nowrap font-medium ${
                                invalidWeeks
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                              }`}
                            >
                              {invalidWeeks ? '格式无效' : `共${row.weeks.length}周`}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Target Timetable & Clear-Current Options */}
            <div className="rounded-2xl p-3.5 bg-slate-900/[0.03] dark:bg-white/[0.04] border border-slate-900/10 dark:border-white/10 space-y-3">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                写入目标与当前课表处理方式
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label
                  className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                    targetTimetable === 'current'
                      ? 'border-blue-500/60 bg-blue-500/10 text-blue-800 dark:text-blue-200 font-semibold'
                      : 'border-slate-900/10 dark:border-white/10'
                  }`}
                >
                  <input
                    type="radio"
                    name="target-timetable"
                    checked={targetTimetable === 'current'}
                    onChange={() => setTargetTimetable('current')}
                  />
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span className="break-words leading-snug min-w-0">
                    写入当前课表「{activeTimetable.name}」
                  </span>
                </label>

                <label
                  className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                    targetTimetable === 'new'
                      ? 'border-blue-500/60 bg-blue-500/10 text-blue-800 dark:text-blue-200 font-semibold'
                      : 'border-slate-900/10 dark:border-white/10'
                  }`}
                >
                  <input
                    type="radio"
                    name="target-timetable"
                    checked={targetTimetable === 'new'}
                    onChange={() => setTargetTimetable('new')}
                  />
                  <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>新建一份独立课表并导入（保留现有课表）</span>
                </label>
              </div>

              {targetTimetable === 'new' ? (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    新课表名称：
                  </label>
                  <input
                    type="text"
                    value={newTimetableName}
                    onChange={(e) => setNewTimetableName(e.target.value)}
                    placeholder="例如：大二下学期课表"
                    className="glass-input flex-1 rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    请选择如何处理「{activeTimetable.name}」当前的现有课程（当前含{' '}
                    {activeTimetable.courses.length} 门课）：
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <label
                      className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        importMode === 'clear_all'
                          ? 'border-rose-500/60 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                          : 'border-slate-900/10 dark:border-white/10'
                      }`}
                    >
                      <input
                        type="radio"
                        name="import-clear-mode"
                        checked={importMode === 'clear_all'}
                        onChange={() => setImportMode('clear_all')}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold flex items-center gap-1">
                          <Eraser className="w-3.5 h-3.5" />
                          清空当前课表后导入
                        </div>
                        <div className="text-[0.6875rem] opacity-80 mt-0.5">
                          删除当前课表所有课程与排课，全新写入
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        importMode === 'replace_import'
                          ? 'border-blue-500/60 bg-blue-500/10 text-blue-800 dark:text-blue-200'
                          : 'border-slate-900/10 dark:border-white/10'
                      }`}
                    >
                      <input
                        type="radio"
                        name="import-clear-mode"
                        checked={importMode === 'replace_import'}
                        onChange={() => setImportMode('replace_import')}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold">仅替换上次教务导入</div>
                        <div className="text-[0.6875rem] opacity-80 mt-0.5">
                          保留手动自建课程，仅覆盖教务来源课程
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        importMode === 'merge'
                          ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                          : 'border-slate-900/10 dark:border-white/10'
                      }`}
                    >
                      <input
                        type="radio"
                        name="import-clear-mode"
                        checked={importMode === 'merge'}
                        onChange={() => setImportMode('merge')}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold">不清空，保留并合并</div>
                        <div className="text-[0.6875rem] opacity-80 mt-0.5">
                          保留当前全部课程，追加本次导入排课
                        </div>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2 pt-2 border-t border-slate-900/10 dark:border-white/10 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeSampleExams}
                  onChange={(e) => setRemoveSampleExams(e.target.checked)}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    同时删除示例考试
                  </div>
                  <div className="text-[0.6875rem] text-slate-600 dark:text-slate-300 mt-0.5">
                    {sampleExamCount > 0
                      ? `检测到 ${sampleExamCount} 场系统示例考试，仅清理示例，不影响手动添加的考试`
                      : '当前已无系统示例考试，不影响手动添加的考试'}
                  </div>
                </div>
              </label>
            </div>

            {confirmError && (
              <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2">
                {confirmError}
              </div>
            )}
          </div>
        )}
      </div>
    </GlassDialog>
  );
};
