// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiApiConfig } from '@/types/models';
import { callAiChatCompletions } from '@/services/nativeBridge';
import { summarizeMemoWithAi } from '@/services/aiMemoService';
import { parseScheduleJsonFromAi } from '@/services/aiScheduleService';
import { recognizeExams } from '@/services/examRecognition';

vi.mock('@/services/nativeBridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/nativeBridge')>();
  return { ...actual, callAiChatCompletions: vi.fn() };
});

const aiConfig: AiApiConfig = {
  enabled: true,
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-test-key',
  model: 'deepseek-flash',
};

describe('AI prompt rules and output cleaning', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends concise title/time rules for memos, cleans noise from titles, and drops late remindAt', async () => {
    const mockedCall = vi.mocked(callAiChatCompletions);
    mockedCall.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                items: [
                  {
                    title: '【通知】1. 高等数学（1）复习*',
                    summary: '明晚 19:00 前提交复习提纲',
                    dueAt: '2026-12-22T19:00',
                    remindAt: '2026-12-22T20:00',
                    location: '明德楼201',
                    subtasks: ['整理错题'],
                    importance: 3,
                    tags: ['学习'],
                    courseName: '高等数学',
                    kind: 'deadline',
                  },
                ],
              }),
            },
          },
        ],
      }),
    });

    const { drafts } = await summarizeMemoWithAi('明天晚上7点前提交高数复习提纲', {
      aiConfig,
      now: new Date('2026-12-21T12:00:00'),
      courses: [
        { id: 'c1', name: '高等数学', teacher: '王老师', color: 'sky', source: 'custom' },
      ],
    });

    const sentSystem = (mockedCall.mock.calls[0]?.[0]?.body as { messages: Array<{ content: string }> }).messages[0].content;
    expect(sentSystem).toContain('极简标题(4~14字)');
    expect(sentSystem).toContain('remindAt 必须早于 dueAt');
    expect(sentSystem).toContain('（1）');

    expect(drafts).toHaveLength(1);
    expect(drafts[0].title).toBe('高等数学（1）复习');
    expect(drafts[0].dueAt).toBe('2026-12-22T19:00');
    expect(drafts[0].remindAt).toBeDefined();
    expect(new Date(drafts[0].remindAt!).getTime()).toBeLessThan(
      new Date(drafts[0].dueAt!).getTime()
    );
  });

  it('cleans trailing course markers and teacher asterisks in AI schedule output', () => {
    const res = parseScheduleJsonFromAi({
      courses: [
        {
          name: '高等数学A（1）_02*',
          teacher: '王宇* 李艳菊＊、曹为学★',
          location: '仙葫1-203',
          dayOfWeek: 1,
          startSlot: 1,
          endSlot: 2,
          weeks: [1, 2, 3],
        },
        {
          name: '中医基础理论（2）',
          teacher: '*',
          location: '明德101',
          dayOfWeek: 2,
          startSlot: 3,
          endSlot: 4,
          weeks: [1, 2],
        },
      ],
    });

    expect(res.entries[0].name).toBe('高等数学');
    expect(res.entries[0].teacher).toBe('王宇 李艳菊、曹为学');
    expect(res.entries[1].name).toBe('中医基础理论');
    expect(res.entries[1].teacher).toBe('待定');
  });

  it('cleans exam noise markers while preserving A/B suffixes and sends cleaning instructions', async () => {
    const mockedCall = vi.mocked(callAiChatCompletions);
    mockedCall.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                exams: [
                  {
                    title: '(0101) 高等数学A（1）*',
                    date: '2026-12-28',
                    startTime: '09:00',
                    endTime: '11:00',
                    location: '教101',
                    seatNumber: '12',
                  },
                ],
              }),
            },
          },
        ],
      }),
    });

    const result = await recognizeExams({ text: '高等数学A 2026-12-28 09:00-11:00' }, aiConfig);
    const sentSystem = (mockedCall.mock.calls[0]?.[0]?.body as { messages: Array<{ content: string }> }).messages[0].content;
    expect(sentSystem).toContain('去除前置课程编号');
    expect(sentSystem).toContain('（1）');
    expect(result.exams).toHaveLength(1);
    expect(result.exams[0].title).toBe('高等数学A');
  });
});
