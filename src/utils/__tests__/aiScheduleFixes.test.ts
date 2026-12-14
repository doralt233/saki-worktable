// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { AiApiConfig } from '@/types/models';
import { requestAiJsonCompletion } from '@/services/aiMemoService';
import { extractDataUrlOcrTextForAi } from '@/utils/pdfScheduleParser';
import {
  compactScheduleSourceForAi,
  parseExtractedPayloadWithAi,
} from '@/services/aiScheduleService';

vi.mock('@/services/aiMemoService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/aiMemoService')>();
  return { ...actual, requestAiJsonCompletion: vi.fn() };
});
vi.mock('@/utils/pdfScheduleParser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/pdfScheduleParser')>();
  return { ...actual, extractDataUrlOcrTextForAi: vi.fn() };
});

describe('aiScheduleService bug fixes', () => {
  it('preserves trailing timetable rows when outer table contains nested tables', () => {
    const html = `
      <div class="wrapper">
        <table id="kbgrid_table_0">
          <tr>
            <td>第1节</td>
            <td><table><tr><td>内嵌子表</td></tr></table></td>
          </tr>
          <tr>
            <td>第5节</td>
            <td><div class="kbcontent">伤寒论<br/>1-16周<br/>5-6节<br/>仙葫1-302</div></td>
          </tr>
        </table>
      </div>
    `;
    const compacted = compactScheduleSourceForAi(html);
    expect(compacted).toContain('内嵌子表');
    expect(compacted).toContain('伤寒论');
    expect(compacted).toContain('仙葫1-302');
  });

  it('keeps original HTML attributes so local table parser fallback succeeds if AI fails', async () => {
    vi.mocked(requestAiJsonCompletion).mockRejectedValueOnce(new Error('HTTP 502 Bad Gateway'));
    const html = `
      <table id="kbtable">
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
        <tr>
          <td>1-2节</td>
          <td><div class="kbcontent">中药学<br/>李老师<br/>1-16周<br/>1-2节<br/>明德楼201</div></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
      </table>
    `;
    const result = await parseExtractedPayloadWithAi(
      {
        pageUrl: 'https://jwxt.example.edu.cn/kbcx',
        title: '个人课表',
        tablesHtml: [html],
      },
      {
        aiConfig: {
          enabled: true,
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'mock',
          model: 'deepseek-flash',
        } as AiApiConfig,
      }
    );
    expect(result.strategyUsed).toBe('qiangzhi');
    expect(result.entries.length).toBeGreaterThan(0);
    expect(result.entries[0].name).toContain('中药学');
    expect(result.warnings.join(' ')).toContain('已保留网页表格识别结果');
  });

  it('falls back to Data-URL OCR + AI text when browser screenshot hits a non-vision model', async () => {
    const provider = vi.mocked(requestAiJsonCompletion);
    provider
      .mockRejectedValueOnce(new Error('HTTP 400 · model does not support vision'))
      .mockResolvedValueOnce({
        json: {
          courses: [
            {
              name: '针灸学',
              teacher: '王教授',
              location: '实训楼401',
              dayOfWeek: 3,
              startSlot: 3,
              endSlot: 4,
              weeks: [1, 2, 3, 4],
            },
          ],
        },
        modelUsed: 'deepseek-flash',
        rawText: '',
        truncated: false,
      });
    vi.mocked(extractDataUrlOcrTextForAi).mockResolvedValueOnce(
      '针灸学 王教授 周三 第3-4节 第1-4周 实训楼401'
    );

    const result = await parseExtractedPayloadWithAi(
      {
        pageUrl: 'https://jwxt.example.edu.cn/canvas',
        title: '课表',
        tablesHtml: [],
        preferAi: true,
        pageScreenshotDataUrl: 'data:image/jpeg;base64,fakeimg',
      },
      {
        aiConfig: {
          enabled: true,
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'mock',
          model: 'deepseek-flash',
        } as AiApiConfig,
      }
    );

    expect(extractDataUrlOcrTextForAi).toHaveBeenCalledTimes(1);
    expect(result.entries[0]).toMatchObject({
      name: '针灸学',
      dayOfWeek: 3,
      startSlot: 3,
      endSlot: 4,
    });
    expect(result.warnings.join(' ')).toContain('本地 OCR 读取网页截图');
  });
});
