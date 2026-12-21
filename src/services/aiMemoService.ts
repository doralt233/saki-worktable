import type {
  AiApiConfig,
  Course,
  ImportanceLevel,
  SemesterConfig,
} from '@/types/models';
import { callAiChatCompletions } from '@/services/nativeBridge';
import {
  computeRecommendedReminders,
  type ParsedNoticeDraft,
} from '@/utils/noticeParser';
import { getAcademicWeek } from '@/utils/scheduleResolver';

export type AiMessageContentPart =
  | { type: 'text'; text: string }
  | {
      type: 'image_url';
      image_url: { url: string; detail?: 'high' | 'low' | 'auto' };
    };

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | AiMessageContentPart[];
}

export function isVisionUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/HTTP\s*(401|403|429)|unauthorized|api key|密钥|too many images|multiple images|only (?:one|1|a single) image|image.{0,20}(?:limit|too large)|多图|仅支持一张/i.test(msg)) return false;
  return /(?:unsupported|not supported|does not support|cannot (?:read|process)|not allowed|不支持|无法识别).{0,55}(?:vision|image|multimodal|picture|图片|图像|看图|多模态)|(?:vision|image|multimodal|picture|图片|图像).{0,55}(?:unsupported|not supported|not allowed|不支持)|text.only|仅支持文本|unknown variant .image_url|content.{0,32}(?:must be a string|expected (?:a )?string)/i.test(msg);
}

export function resolveChatCompletionsUrl(baseUrl: string): string {
  const cleaned = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  if (/\/chat\/completions$/i.test(cleaned)) {
    return cleaned;
  }
  if (/\/v1(?:beta\/openai)?$/i.test(cleaned) || /\/openai$/i.test(cleaned)) {
    return `${cleaned}/chat/completions`;
  }
  return `${cleaned}/v1/chat/completions`;
}

function stripThinkingAndFences(raw: string): string {
  let s = (raw || '').replace(/^\uFEFF/, '').trim();
  // Strip DeepSeek / reasoning model <think>...</think> blocks (closed or truncated)
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  s = s.replace(/<think>[\s\S]*$/gi, '').trim();

  const closedFence = s.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (closedFence?.[1]) {
    return closedFence[1].trim();
  }
  const openFence = s.match(/```(?:json)?\s*([\s\S]*)$/i);
  if (openFence?.[1]) {
    return openFence[1].trim();
  }
  return s;
}

function sanitizeJsonString(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inString = false;
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    // Remove trailing commas right before } or ]
    if (ch === ',') {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j])) j++;
      if (j < raw.length && (raw[j] === '}' || raw[j] === ']')) {
        continue;
      }
    }
    out += ch;
  }

  return out;
}

function fixUnescapedInnerQuotes(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        let j = i + 1;
        while (j < raw.length && /\s/.test(raw[j])) j++;
        const nextCh = j < raw.length ? raw[j] : '';
        if (!nextCh || nextCh === ',' || nextCh === '}' || nextCh === ']' || nextCh === ':') {
          inString = false;
          out += ch;
        } else {
          // Likely an unescaped double quote inside prose string
          out += '”';
        }
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = true;
    }
    out += ch;
  }

  return out;
}

function repairTruncatedJson(raw: string): string | null {
  const start = raw.search(/[\[{]/);
  if (start < 0) return null;
  const s = raw.slice(start);

  const stack: Array<'}' | ']'> = [];
  let inString = false;
  let escaped = false;
  let lastValidElementEnd = -1;
  let lastPendingColonOrComma = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        // Peek ahead past whitespace to see if this string was a property key
        let j = i + 1;
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] !== ':') {
          lastValidElementEnd = i;
          lastPendingColonOrComma = false;
        } else {
          lastPendingColonOrComma = true;
        }
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      stack.push('}');
      lastValidElementEnd = i;
      lastPendingColonOrComma = false;
      continue;
    }
    if (ch === '[') {
      stack.push(']');
      lastValidElementEnd = i;
      lastPendingColonOrComma = false;
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
        lastValidElementEnd = i;
        lastPendingColonOrComma = false;
      }
      continue;
    }
    if (ch === ',' || ch === ':') {
      lastPendingColonOrComma = true;
      continue;
    }
    if (!/\s/.test(ch)) {
      if (/[0-9truefalsn.eE+\-]/.test(ch)) {
        lastValidElementEnd = i;
        lastPendingColonOrComma = false;
      }
    }
  }

  let base = s;
  if (inString || lastPendingColonOrComma || stack.length > 0) {
    if (lastValidElementEnd >= 0) {
      base = s.slice(0, lastValidElementEnd + 1);
    }
  }
  base = base.replace(/[,:\s]+$/, '');

  // Recalculate open brackets cleanly after trimming
  const finalStack: Array<'}' | ']'> = [];
  let inStr2 = false;
  let esc2 = false;
  for (let i = 0; i < base.length; i++) {
    const ch = base[i];
    if (inStr2) {
      if (esc2) esc2 = false;
      else if (ch === '\\') esc2 = true;
      else if (ch === '"') inStr2 = false;
      continue;
    }
    if (ch === '"') inStr2 = true;
    else if (ch === '{') finalStack.push('}');
    else if (ch === '[') finalStack.push(']');
    else if ((ch === '}' || ch === ']') && finalStack[finalStack.length - 1] === ch) {
      finalStack.pop();
    }
  }
  if (inStr2) base += '"';
  while (finalStack.length > 0) {
    base += finalStack.pop();
  }
  return sanitizeJsonString(base);
}

function salvageJsonObjects(raw: string): Record<string, unknown> | null {
  const objects: Array<Record<string, unknown>> = [];
  let inString = false;
  let escaped = false;
  const startStack: number[] = [];

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      startStack.push(i);
      continue;
    }
    if (ch === '}' && startStack.length > 0) {
      const startIdx = startStack.pop()!;
      // Skip outermost root wrapper candidate if nested objects exist inside it
      if (startStack.length === 0 && objects.length > 0) continue;
      const chunk = raw.slice(startIdx, i + 1);
      if (chunk.length > 25000) continue;
      for (const candidate of [
        sanitizeJsonString(chunk),
        sanitizeJsonString(fixUnescapedInnerQuotes(chunk)),
      ]) {
        try {
          const parsed = JSON.parse(candidate) as unknown;
          if (
            parsed &&
            typeof parsed === 'object' &&
            !Array.isArray(parsed)
          ) {
            const rec = parsed as Record<string, unknown>;
            if (
              typeof rec.title === 'string' ||
              typeof rec.name === 'string' ||
              typeof rec.summary === 'string' ||
              rec.dayOfWeek !== undefined
            ) {
              objects.push(rec);
            }
          }
          break;
        } catch {
          // Try next sanitization variant
        }
      }
    }
  }

  if (objects.length === 0) return null;
  const looksLikeSchedule = objects.some(
    (o) => typeof o.name === 'string' || o.dayOfWeek !== undefined
  );
  if (looksLikeSchedule || /"courses"\s*:/.test(raw)) {
    return { courses: objects };
  }
  return { items: objects };
}

function tryParseWithFallbacks(candidate: string): unknown | null {
  const attempts: string[] = [];
  const sanitized = sanitizeJsonString(candidate);
  const quoteFixed = sanitizeJsonString(fixUnescapedInnerQuotes(candidate));
  attempts.push(candidate, sanitized, quoteFixed);

  const repaired1 = repairTruncatedJson(sanitized);
  if (repaired1) attempts.push(repaired1);
  const repaired2 = repairTruncatedJson(quoteFixed);
  if (repaired2) attempts.push(repaired2);

  for (const text of attempts) {
    if (!text) continue;
    try {
      return JSON.parse(text);
    } catch {
      // Continue to next recovery strategy
    }
  }
  return null;
}

export function extractJsonObjectFromAiText(rawContent: string): unknown {
  const trimmed = (rawContent || '').trim();
  if (!trimmed) {
    throw new Error('AI 返回内容为空');
  }

  const candidate = stripThinkingAndFences(trimmed);
  const direct = tryParseWithFallbacks(candidate);
  if (direct !== null) {
    return direct;
  }

  const objStart = candidate.indexOf('{');
  const objEnd = candidate.lastIndexOf('}');
  if (objStart >= 0) {
    const slice =
      objEnd > objStart
        ? candidate.slice(objStart, objEnd + 1)
        : candidate.slice(objStart);
    const parsedObj = tryParseWithFallbacks(slice);
    if (parsedObj !== null) return parsedObj;
  }

  const arrStart = candidate.indexOf('[');
  const arrEnd = candidate.lastIndexOf(']');
  if (arrStart >= 0) {
    const slice =
      arrEnd > arrStart
        ? candidate.slice(arrStart, arrEnd + 1)
        : candidate.slice(arrStart);
    const parsedArr = tryParseWithFallbacks(slice);
    if (parsedArr !== null) return parsedArr;
  }

  const salvaged = salvageJsonObjects(candidate);
  if (salvaged) {
    return salvaged;
  }

  throw new Error('AI 返回格式不是有效的 JSON');
}

function parseLocalDateTimeInput(val?: unknown): Date | null {
  if (typeof val !== 'string') return null;
  const clean = val.trim().replace(' ', 'T');
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const dt = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    0,
    0
  );
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function normalizeImportance(val: unknown): ImportanceLevel {
  const num = Number(val);
  if (num >= 3) return 3;
  if (num <= 1) return 1;
  return 2;
}

function extractErrorMessageFromBody(bodyText: string, fallback: string): string {
  if (!bodyText) return fallback;
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error) return parsed.error;
    if (
      parsed.error &&
      typeof parsed.error === 'object' &&
      parsed.error.message
    ) {
      return parsed.error.message;
    }
    if (parsed.message) return parsed.message;
  } catch {
    // Plain-text error response
  }
  return `${fallback}: ${bodyText.slice(0, 120)}`;
}

function extractAssistantTextFromEnvelope(rawBody: string) {
  let parsedEnvelope: {
    choices?: Array<{
      finish_reason?: string;
      message?: {
        content?:
          | string
          | Array<{ type?: string; text?: string }>;
      };
    }>;
  };
  try {
    parsedEnvelope = JSON.parse(rawBody);
  } catch {
    throw new Error('AI 接口响应不是有效的 JSON');
  }

  const content = parsedEnvelope?.choices?.[0]?.message?.content;
  const truncated = parsedEnvelope?.choices?.[0]?.finish_reason === 'length';
  if (typeof content === 'string') {
    return { text: content, truncated };
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('\n')
      .trim();
    return { text: joined, truncated };
  }
  if (parsedEnvelope?.choices?.[0]?.message) return { text: '', truncated };
  throw new Error('AI 接口未返回有效文本内容');
}

// Retry a transient transport failure once per recognition, even if a JSON retry follows.
function canRetryAiTransport(status: number, error: string) {
  return [502, 503, 504].includes(status) ||
    (status === 0 && /超时|timed?[_ ]?out|timeout|fetch failed|failed to fetch|network error|网络请求失败|connection.*(?:reset|closed|refused)|ERR_NETWORK_CHANGED|ERR_CONNECTION_(?:RESET|CLOSED|REFUSED)|socket hang up/i.test(error));
}

function aiResponseError(response: Awaited<ReturnType<typeof callAiChatCompletions>>) {
  if (response.status === 0) {
    const detail = response.error || '未知网络错误';
    if (/timed?[_ ]?out|timeout|超时/i.test(detail)) return `连接 AI 服务超时（${detail}）`;
    if (/proxy|tunnel/i.test(detail)) return `AI 请求未能通过系统代理（${detail}）`;
    if (/ENOTFOUND|NAME_NOT_RESOLVED|UnknownHostException|unable to resolve host/i.test(detail)) {
      return `无法解析 AI 服务域名（${detail}）`;
    }
    return `未能连接 AI 服务（${detail}）`;
  }
  return `HTTP ${response.status} · ${extractErrorMessageFromBody(response.body, response.error || 'AI 服务请求失败')}`;
}

export async function requestAiJsonCompletion(
  aiConfig: AiApiConfig,
  messages: AiChatMessage[],
  options?: {
    maxTokens?: number;
    temperature?: number;
    preferJsonObject?: boolean;
  }
): Promise<{ json: unknown; modelUsed: string; rawText: string; truncated: boolean }>  {
  const url = resolveChatCompletionsUrl(aiConfig.baseUrl);
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('请先在设置中填写有效的 AI API 地址');
  }
  if (!aiConfig.apiKey.trim() && aiConfig.provider !== 'custom') {
    throw new Error('请先在设置中填写 AI API 密钥');
  }
  const model = aiConfig.model.trim();
  if (!model) {
    throw new Error('请先在设置中填写模型名称');
  }

  const maxTokens = options?.maxTokens ?? 4096;
  const temperature = options?.temperature ?? 0.2;
  const preferJsonObject = options?.preferJsonObject ?? true;
  const officialDeepSeek = new URL(url).hostname === 'api.deepseek.com' && /^deepseek-(?:flash|v4-pro)$/i.test(model);

  let transportRetryUsed = false;
  const send = async (body: Record<string, unknown>) => {
    const request = { url, apiKey: aiConfig.apiKey, body };
    const response = await callAiChatCompletions(request);
    if (!response.ok && !transportRetryUsed && canRetryAiTransport(response.status, response.error ?? '')) {
      transportRetryUsed = true;
      await new Promise(resolve => setTimeout(resolve, 400));
      return callAiChatCompletions(request);
    }
    return response;
  };

  const sendOnce = async (
    useJsonFormat: boolean,
    msgs: AiChatMessage[]
  ) => {
    const body: Record<string, unknown> = {
      model,
      messages: msgs,
      temperature,
      max_tokens: maxTokens,
      ...(officialDeepSeek ? { thinking: { type: 'disabled' } } : {}),
    };
    if (useJsonFormat) {
      body.response_format = { type: 'json_object' };
    }

    let resp = await send(body);

    if (!resp.ok && useJsonFormat && (resp.status === 400 || resp.status === 422)) {
      const errMsg = extractErrorMessageFromBody(resp.body, resp.error || '');
      if (/response_format|json_object|unsupported|not support|unknown|invalid/i.test(errMsg)) {
        const fallbackBody = { ...body };
        delete fallbackBody.response_format;
        resp = await send(fallbackBody);
      }
    }

    if (!resp.ok) {
      throw new Error(aiResponseError(resp));
    }
    return extractAssistantTextFromEnvelope(resp.body);
  };

  let { text: rawText, truncated } = await sendOnce(preferJsonObject, messages);
  try {
    const parsed = extractJsonObjectFromAiText(rawText);
    return { json: parsed, modelUsed: model, rawText, truncated };
  } catch (firstErr) {
    // One automatic compact-JSON retry when model output was truncated or malformed
    const empty = !rawText.trim();
    const retryMessages: AiChatMessage[] = [
      ...messages,
      ...(empty ? [] : [{ role: 'assistant' as const, content: rawText.slice(0, 600) }]),
      {
        role: 'user',
        content:
          '上一条回复的 JSON 不完整或格式有误。请严格只输出一个合法、紧凑的单行 JSON 对象，不要附加任何解释或思考过程，字符串内需要引号时请改用中文引号“”，禁止出现未转义的英文双引号。',
      },
    ];
    try {
      ({ text: rawText, truncated } = await sendOnce(preferJsonObject && !empty, retryMessages));
      const retried = extractJsonObjectFromAiText(rawText);
      return { json: retried, modelUsed: model, rawText, truncated };
    } catch (retryError) {
      const detail = retryError instanceof Error ? retryError.message : String(retryError);
      if (empty) throw new Error(`AI 首次返回空正文，重试失败：${detail}`);
      throw firstErr;
    }
  }
}

export async function testAiConnection(
  aiConfig: AiApiConfig
): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  const url = resolveChatCompletionsUrl(aiConfig.baseUrl);
  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, error: '请填写以 http:// 或 https:// 开头的有效 API 地址' };
  }
  if (!aiConfig.model.trim()) {
    return { ok: false, error: '请填写模型名称' };
  }
  const startedAt = Date.now();
  try {
    await requestAiJsonCompletion(aiConfig, [
      { role: 'user', content: 'ASCII JSON only. Respond with {"ok":true}.' },
    ], { maxTokens: 128, temperature: 0 });
    return { ok: true, latencyMs: Math.max(1, Date.now() - startedAt) };
  } catch (error) {
    return { ok: false, latencyMs: Math.max(1, Date.now() - startedAt),
      error: error instanceof Error ? error.message : String(error) };
  }
}

function cleanMemoTitle(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const cleaned = trimmed
    .replace(/^(?:[【\[]\s*(?:通知|公告|提醒|转发|群通知)\s*[】\]]\s*)+/, '')
    .replace(/^(?:(?:[0-9０-９]+[.、)）]|[（(]\s*[0-9０-９]+\s*[）)]|[一二三四五六七八九十]+、)\s*)+/, '')
    .replace(/[*＊★☆]+/g, '')
    .replace(/(?:\s*(?:[_＿]\s*[0-9０-９]{1,3}|[（(]\s*[0-9０-９]+\s*[）)]))+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || trimmed;
}

export async function summarizeMemoWithAi(
  rawInput: string,
  options: {
    aiConfig: AiApiConfig;
    now?: Date;
    semester?: SemesterConfig;
    courses?: Course[];
  }
): Promise<{ drafts: ParsedNoticeDraft[]; modelUsed: string }> {
  const cleanInput = rawInput.trim();
  if (!cleanInput) {
    throw new Error('请先输入需要总结的备忘内容');
  }

  const now = options.now ?? new Date();
  const courses = options.courses ?? [];
  const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
  const nowStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} (星期${weekNames[now.getDay()]})`;
  const academicWeek = options.semester
    ? getAcademicWeek(options.semester, now)
    : undefined;
  const courseListStr =
    courses.length > 0
      ? courses.map((c) => c.name).slice(0, 30).join('、')
      : '无';

  const systemPrompt = [
    '你是“小祥工作表”的智能备忘提取助手。请把用户的一段通知、需求或口述文字总结成结构化备忘 JSON。',
    `当前本地时间：${nowStr}${academicWeek ? `，当前教学周：第 ${academicWeek} 周` : ''}。`,
    `用户课表已有课程：${courseListStr}。`,
    '请严格只输出纯 JSON（不要输出解释或多余文本，字符串内如需引用请用中文引号“”避免破坏 JSON 转义），格式为：',
    '{"items":[{"title":"极简标题(4~14字)","summary":"精炼摘要(<=100字)","dueAt":"YYYY-MM-DDTHH:mm或空字符串","remindAt":"YYYY-MM-DDTHH:mm或空字符串","location":"具体地点或空字符串","subtasks":["具体待办1","具体待办2"],"importance":2,"tags":["标签"],"courseName":"匹配的已有课程名或空字符串","kind":"deadline|event|general"}]}',
    '规则：',
    '1. 标题极简：title 控制在 4~14 字，直接提炼「核心事件+动作」（如“南宁马拉松志愿者报名”“马拉松岗前培训”“操作系统期中复习”）；去掉“关于”“的通知”“全体同学”“预计”“请各班”等公文套话，去掉序号前缀（如 1.、（1）、一、）、课程名后的无用序号符号（如（1）、(2)、_01）以及人名/教师名后的 *、＊、★、☆ 等标记符号。',
    '2. 时间精确：相对日期（今天/明天/后天/本周五/下周三）结合当前本地时间精确换算为 YYYY-MM-DDTHH:mm；原文给出“月日（星期）”时结合星期信息定位正确年份。',
    '3. 时间区间与缺省：遇时间区间（如 10:40-11:40、5:30-14:00），活动/会议/培训（kind="event"）的 dueAt 填开始时间，提交/报名截止类（kind="deadline"）填关键开始或截止时刻，并将完整时间段写入 summary；仅有日期无具体时刻时，deadline 填当日 23:59，event 填 09:00；原文未提及时间时 dueAt 必须为 ""，禁止编造。',
    '4. 提醒时间：remindAt 必须早于 dueAt（如提前 30~60 分钟或前一天）；原文无明确提醒要求时填 "" 由系统自动推荐，禁止晚于 dueAt。',
    '5. 待办与地点：明确提取地点与具体行动清单 subtasks（没有则给 []），去掉人名后的 * 等无用符号。',
    '6. 多阶段拆分：若长通知包含多个独立日期节点（例如报名、查看录取、岗前培训、正式活动等），请拆分为多条按时间先后排列的 item，每条严格对应各自的时间、地点与要求，不得串台。',
  ].join('\n');

  const { json: rawJson, modelUsed } = await requestAiJsonCompletion(
    options.aiConfig,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: cleanInput },
    ],
    { maxTokens: 4096, temperature: 0.2, preferJsonObject: true }
  );

  const rawItems: Array<Record<string, unknown>> = Array.isArray(rawJson)
    ? rawJson
    : rawJson &&
        typeof rawJson === 'object' &&
        Array.isArray((rawJson as { items?: unknown }).items)
      ? ((rawJson as { items: Array<Record<string, unknown>> }).items)
      : rawJson && typeof rawJson === 'object'
        ? [rawJson as Record<string, unknown>]
        : [];

  if (rawItems.length === 0) {
    throw new Error('AI 未总结出有效备忘条目');
  }

  const drafts: ParsedNoticeDraft[] = rawItems.map((item, idx) => {
    const title = cleanMemoTitle(String(item.title || '')) || '智能备忘事项';
    const description =
      String(item.summary || item.description || '').trim() || cleanInput;
    const location = String(item.location || '').trim() || undefined;
    const subtasks = Array.isArray(item.subtasks)
      ? item.subtasks
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];
    const kindRaw = String(item.kind || '');
    const kind: ParsedNoticeDraft['kind'] =
      kindRaw === 'deadline' || kindRaw === 'event' ? kindRaw : 'general';
    const parsedDue = parseLocalDateTimeInput(item.dueAt);
    const rawParsedRemind = parseLocalDateTimeInput(item.remindAt);
    const parsedRemind =
      rawParsedRemind && parsedDue && rawParsedRemind.getTime() > parsedDue.getTime()
        ? null
        : rawParsedRemind;

    const rec = computeRecommendedReminders(parsedDue, kind, now);
    const finalDueAt = parsedDue ? rec.dueAt : undefined;
    const finalRemindAt = parsedRemind
      ? `${String(parsedRemind.getFullYear())}-${String(parsedRemind.getMonth() + 1).padStart(2, '0')}-${String(parsedRemind.getDate()).padStart(2, '0')}T${String(parsedRemind.getHours()).padStart(2, '0')}:${String(parsedRemind.getMinutes()).padStart(2, '0')}`
      : rec.remindAt;

    const courseNameHint = String(item.courseName || '').trim();
    const matchedCourse = courseNameHint
      ? courses.find(
          (c) =>
            c.name === courseNameHint ||
            c.name.includes(courseNameHint) ||
            courseNameHint.includes(c.name)
        )
      : undefined;

    const tags = Array.isArray(item.tags)
      ? item.tags
          .map((t) => String(t || '').trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];

    const extraInfo: string[] = [];
    if (location) extraInfo.push(`地点: ${location}`);
    if (subtasks.length > 0) extraInfo.push(`${subtasks.length} 项待办`);

    return {
      uid: `ai-notice-${Date.now().toString(36)}-${idx}`,
      rawText: cleanInput,
      title,
      description,
      location,
      subtasks,
      importance: normalizeImportance(item.importance),
      dueAt: finalDueAt,
      remindAt: finalRemindAt,
      reminders: rec.reminders,
      tags: tags.length > 0 ? tags : ['AI总结'],
      courseId: matchedCourse?.id,
      matchedCourseName: matchedCourse?.name,
      kind,
      summaryHint: `AI (${modelUsed}) 已总结${extraInfo.length > 0 ? ` · ${extraInfo.join(' · ')}` : ''}`,
      source: 'ai',
    };
  });

  return { drafts, modelUsed };
}
