import { expect, it, vi } from 'vitest';
import { parseScheduleFileWithAi } from '@/services/aiScheduleService';
import type { AiApiConfig } from '@/types/models';
import { requestAiJsonCompletion } from '@/services/aiMemoService';

vi.mock('@/utils/pdfScheduleParser', () => ({
  async *readPdfPagesForAi() {
    yield { pageNo: 1, totalPages: 3, text: '第 1 页文字课表 '.repeat(10) };
    yield { pageNo: 2, totalPages: 3, text: '', renderImage: async () => 'data:image/jpeg;base64,2' };
    yield { pageNo: 3, totalPages: 3, text: '', renderImage: async () => 'data:image/jpeg;base64,3' };
  },
}));
vi.mock('@/services/aiMemoService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/aiMemoService')>();
  return { ...actual, requestAiJsonCompletion: vi.fn() };
});

it('keeps courses after a failed scanned page, deduplicates and warns about a truncated response', async () => {
  const classA = { name: '第一门', dayOfWeek: 1, startSlot: 1, endSlot: 2, weeks: [1] };
  const classB = { name: '第三页的课', dayOfWeek: 5, startSlot: 3, endSlot: 4, weeks: [1] };
  const request = vi.mocked(requestAiJsonCompletion);
  request.mockResolvedValueOnce({ json: { courses: [classA] }, truncated: false, modelUsed: 'test', rawText: '' });
  request.mockRejectedValueOnce(new Error('请求超时'));
  request.mockResolvedValueOnce({ json: { courses: [classA, classB] }, truncated: true, modelUsed: 'test', rawText: '' });

  const result = await parseScheduleFileWithAi(new File([], 'mixed.pdf'), {
    aiConfig: { model: 'test' } as AiApiConfig,
  });

  expect(request).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(request.mock.calls[2][1])).toContain('data:image/jpeg;base64,3');
  expect(result.entries.map(entry => entry.name)).toEqual(['第一门', '第三页的课']);
  expect(result.warnings.join('\n')).toContain('PDF 第 2 页识别失败');
  expect(result.warnings.join('\n')).toContain('PDF 第 3 页：模型输出达到长度上限');
});
