// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { parseExamSource, recognizeExams, validExam } from '@/services/examRecognition';
import { requestAiJsonCompletion } from '@/services/aiMemoService';
import { extractDataUrlOcrTextForAi } from '@/utils/pdfScheduleParser';
import type { AiApiConfig } from '@/types/models';

vi.mock('@/services/aiMemoService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/aiMemoService')>();
  return { ...actual, requestAiJsonCompletion: vi.fn() };
});
vi.mock('@/utils/pdfScheduleParser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/pdfScheduleParser')>();
  return { ...actual, extractDataUrlOcrTextForAi: vi.fn() };
});

it('imports reordered webpage columns and keeps an editable missing end time', () => {
  const rows = parseExamSource('<table><tr><th>考场</th><th>考试时间</th><th>课程名称</th><th>座位号</th></tr><tr><td>302</td><td>2026年12月20日 9:00-11:00</td><td>高等数学</td><td>12</td></tr><tr><td>103</td><td>2026-12-21 9:00</td><td>英语</td><td></td></tr></table>');
  expect(rows[0]).toMatchObject({ title: '高等数学', date: '2026-12-20', startTime: '09:00', location: '302', seatNumber: '12' });
  expect(rows.map(validExam)).toEqual([true, false]);
  expect(validExam({ ...rows[0], date: '2026-02-30' })).toBe(false);
});
it('normalizes and deduplicates AI output and reports truncation', async () => {
  const exam = { title: '高数', date: '2026-12-20', startTime: '9:00', endTime: '11:00' };
  vi.mocked(requestAiJsonCompletion).mockResolvedValue({ json: { exams: [exam, exam] }, modelUsed: 'test', rawText: '', truncated: true });
  const result = await recognizeExams({ text: '示例考试表' }, {} as AiApiConfig);
  expect(result.exams).toHaveLength(1);
  expect(validExam(result.exams[0])).toBe(true);
  expect(result.warning).toContain('截断');
});

it('preserves every timeline card when the AI response drops entries', async () => {
  const rows = ['课程甲', '课程乙', '课程丙'].map((title, index) =>
    `<div class="timeline-item"><h5 class="widget-title">（12345678-01）${title}</h5>
    <div class="widget-main">考试名称:&nbsp;期末考试<br>考试时间:&nbsp;18周&nbsp;2027-01-0${6 + index} 星期三 09:00-11:00<br>地点:&nbsp;东配&nbsp;104<br>座位号:&nbsp;12<br></div></div>`);
  const source = '<table><tr><th>课程名</th><th>考试日期</th></tr></table>' + rows.join('');
  const parsed = parseExamSource(source);
  expect(parsed.map(exam => exam.title)).toEqual(['课程甲', '课程乙', '课程丙']);
  expect(parsed.every(validExam)).toBe(true);
  const provider = vi.mocked(requestAiJsonCompletion);
  provider.mockResolvedValueOnce({ json: { exams: [parsed[0]] }, modelUsed: 'test', rawText: '', truncated: false });
  const result = await recognizeExams({ text: source }, {} as AiApiConfig);
  expect(result.exams).toEqual(parsed);
  expect(result.warning).toContain('2 场');
  expect(provider.mock.lastCall?.[1][1].content).toContain('课程丙');
});

it('handles 排序 column suffixes, varied location headers, and dates with week text', async () => {
  const rows = parseExamSource(
    '<table><tr><th>课程名称排序</th><th>考试时间排序</th><th>考试地点(教室)</th><th>座位号排序</th></tr>' +
    '<tr><td>生理学</td><td>2026年12月20日 09:00-11:00</td><td>仙葫1-203</td><td>A09</td></tr></table>'
  );
  expect(rows[0]).toMatchObject({
    title: '生理学',
    date: '2026-12-20',
    startTime: '09:00',
    endTime: '11:00',
    location: '仙葫1-203',
    seatNumber: 'A09',
  });
  expect(validExam(rows[0])).toBe(true);

  vi.mocked(requestAiJsonCompletion).mockResolvedValueOnce({
    json: { exams: [{ title: '方剂学', date: '2026年12月22日 第18周', startTime: '14:30', endTime: '16:30', location: '明德201' }] },
    modelUsed: 'test',
    rawText: '',
    truncated: false,
  });
  const aiRes = await recognizeExams({ text: '方剂学 2026年12月22日 14:30' }, {} as AiApiConfig);
  expect(aiRes.exams[0]).toMatchObject({ date: '2026-12-22', startTime: '14:30', endTime: '16:30' });
  expect(validExam(aiRes.exams[0])).toBe(true);
});

it('prefers cleaner AI exam fields and preserves distinct exams sharing date and startTime', async () => {
  const source =
    '<table><tr><th>课程</th><th>考试时间</th><th>教室</th></tr>' +
    '<tr><td>(CS101)高等数学A</td><td>2026-12-25 09:00-11:00</td><td>教101</td></tr></table>';
  vi.mocked(requestAiJsonCompletion).mockResolvedValueOnce({
    json: {
      exams: [
        { title: '高等数学A', date: '2026-12-25', startTime: '09:00', endTime: '11:00', location: '教学楼101' },
        { title: '大学英语四级口语', date: '2026-12-25', startTime: '09:00', endTime: '10:30', location: '外语楼202' },
      ],
    },
    modelUsed: 'test',
    rawText: '',
    truncated: false,
  });
  const result = await recognizeExams({ text: source }, {} as AiApiConfig);
  expect(result.exams).toHaveLength(2);
  expect(result.exams[0]).toMatchObject({ title: '高等数学A', location: '教学楼101' });
  expect(result.exams[1]).toMatchObject({ title: '大学英语四级口语', location: '外语楼202' });
});

it('falls back to local OCR + AI text when a non-vision model rejects an exam screenshot', async () => {
  const provider = vi.mocked(requestAiJsonCompletion);
  provider
    .mockRejectedValueOnce(new Error('HTTP 400 · model does not support vision image input'))
    .mockResolvedValueOnce({
      json: { exams: [{ title: '中医基础理论', date: '2026-12-28', startTime: '09:00', endTime: '11:00', location: '合202', seatNumber: '18' }] },
      modelUsed: 'deepseek-flash',
      rawText: '',
      truncated: false,
    });
  vi.mocked(extractDataUrlOcrTextForAi).mockResolvedValueOnce('中医基础理论 2026-12-28 09:00-11:00 合202 座位18');

  const result = await recognizeExams(
    { image: 'data:image/jpeg;base64,fake' },
    { model: 'deepseek-flash' } as AiApiConfig
  );
  expect(extractDataUrlOcrTextForAi).toHaveBeenCalledTimes(1);
  expect(result.exams).toHaveLength(1);
  expect(result.exams[0].title).toBe('中医基础理论');
  expect(result.warning).toContain('本地 OCR');
});

it('fills absent exam details from the matching source without blocking import', async () => {
  const text = '课程,考试时间,考场,座位号\n英语,2026-12-21 09:00-11:00,302,18';
  const [local] = parseExamSource(text);
  for (const missing of [{ endTime: '' }, { date: '' }, { startTime: '' }, { endTime: '08:00' }]) {
    vi.mocked(requestAiJsonCompletion).mockResolvedValueOnce({
      json: { exams: [{ ...local, ...missing, location: '', seatNumber: '' }] },
      modelUsed: 'test', rawText: '', truncated: false,
    });
    const result = await recognizeExams({ text }, {} as AiApiConfig);
    expect(result.exams).toEqual([local]);
    expect(result.exams.every(validExam)).toBe(true);
    expect(result.warning).toContain('补全');
  }
});
