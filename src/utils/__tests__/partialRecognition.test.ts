import { expect, it, vi } from 'vitest';
import { parseScheduleImageWithAi, parseScheduleTextWithAi } from '@/services/aiScheduleService';
import { requestAiJsonCompletion } from '@/services/aiMemoService';
import type { AiApiConfig } from '@/types/models';

vi.mock('@/services/aiMemoService', async (original) => ({
  ...await original<typeof import('@/services/aiMemoService')>(), requestAiJsonCompletion: vi.fn(),
}));
vi.mock('@/utils/pdfScheduleParser', () => ({
  renderWeekImageRegionsForAi: async () => Array(7).fill('day'),
  renderImageFileToDataUrlForAi: async () => 'whole',
}));
const options = { aiConfig: { model: 'mock' } as AiApiConfig };
const response = { json: { courses: [{ name: '高等数学', dayOfWeek: 1, startSlot: 1,
  endSlot: 2, weeks: [1, 2] }] }, modelUsed: 'test', rawText: '', truncated: false };

it('keeps missing courses and room details without duplicating cleaned names', async () => {
  const html = '<table id="kbtable"><tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>' +
    '<tr><td>1-2节</td>' + ['高等数学A（1）_16', '中药学'].map(name =>
      '<td><div class="kbcontent">' + name + '<br/>李老师<br/>1-2周<br/>1-2节<br/>明德楼201</div></td>').join('') +
    '<td></td><td></td><td></td></tr></table>';
  vi.mocked(requestAiJsonCompletion).mockResolvedValueOnce(response);
  const result = await parseScheduleTextWithAi(html, options);
  expect(result.schedules).toHaveLength(2);
  expect(result.entries[0].location).toContain('201');
  expect(result.warnings.join()).toContain('补回');
});

it('retries seven images as one when provider limits count', async () => {
  const request = vi.mocked(requestAiJsonCompletion);
  request.mockRejectedValueOnce(new Error('Only one image is allowed per request')).mockResolvedValueOnce(response);
  const result = await parseScheduleImageWithAi(new File([], 'week.png'), options);
  expect(result.entries).toHaveLength(1);
  expect(request.mock.lastCall?.[1][1].content).toHaveLength(2);
  expect(JSON.stringify(request.mock.lastCall)).toContain('whole');
});
