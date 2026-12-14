import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import {
  parseExtractedPayload,
  parseScheduleHtml,
  parseScheduleIcs,
  parseWeekExpression,
} from '@/utils/scheduleParser';
import {
  mergeSlicedOcrItems,
  planLongImageSlices,
  reconstructScheduleFromPdfPages,
} from '@/utils/pdfScheduleParser';
import {
  exportToICS,
  formatSlotLabel,
  formatSlotRangeLabel,
  getSlotTimes,
  getSlotVisualSpan,
} from '@/utils/scheduleResolver';
import { applyImportToState } from '@/utils/timetableProfiles';
import { createSampleState } from '@/data/sampleData';
import type { CourseSchedule, TimeSlot } from '@/types/models';
import {
  detectMainTableGrid,
  normalizeOcrText,
  reconstructHtmlFromOcrCells,
  type SpriteCellPlacement,
} from '@/utils/tableImageSegmenter';
import type { NativeOcrLine } from '@/services/nativeBridge';

describe('Multi-school academic timetable import suite', () => {
  it('detects static AJAX-loaded URP source shell and returns actionable guidance', () => {
    const staticUrpHtml = `
      <!DOCTYPE html><html><head><title>本学期课程表</title></head><body>
      <script>
        function searchSemester() {
          url = "/student/courseSelect/thisSemesterCurriculum/ajaxStudentSchedule/callback";
        }
      </script>
      <div id="mycoursetable"></div>
      <div id="infoTable"></div>
      <table id="xmtable"><thead><tr><td>课程号</td><td>课序号</td><td>课程名</td><td>实习安排</td></tr></thead><tbody id="xmtbody"></tbody></table>
      </body></html>
    `;
    const res = parseScheduleHtml(staticUrpHtml);
    expect(res.courses).toHaveLength(0);
    expect(res.strategyUsed).toBe('empty');
    expect(res.warnings[0]).toContain('异步加载课表');
  });

  it('parses rendered URP #mycoursetable with dual side-by-side class_div and .tools noise', () => {
    const urpRenderedHtml = `
      <div id="mycoursetable">
        <table>
          <tr>
            <th>节次/时间</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th>
          </tr>
          <tr>
            <td>第一节(08:00-08:45)</td>
            <td id="1_1"></td>
            <td id="2_1" rowspan="2">
              <div class="class_div" classNum="2">
                <p>体育(1)_06</p>
                <p>杨斌*</p>
                <p>4-17周</p>
                <p>1-2节</p>
                <p>校本部操场风雨操场-羽毛球场</p>
                <div class="tools"><a title="日历">日历</a><a>中文大纲</a></div>
              </div>
            </td>
            <td id="3_1"></td>
            <td id="4_1" rowspan="2">
              <div class="class_div" classNum="2">
                <p>建筑环境与能源应用专业导论_01</p>
                <p>王宇* 李艳菊</p>
                <p>16-17周</p>
                <p>1-2节</p>
                <p>校本部西配403</p>
                <div class="tools"><a>日历</a></div>
              </div>
              <div class="class_div" classNum="2">
                <p>机械图学B(1)_03</p>
                <p>童磊*</p>
                <p>6-15周</p>
                <p>1-2节</p>
                <p>校本部东配204</p>
              </div>
            </td>
            <td id="5_1"></td>
          </tr>
          <tr><td>第二节(08:50-09:35)</td><td></td><td></td><td></td></tr>
        </table>
      </div>
    `;
    const res = parseScheduleHtml(urpRenderedHtml);
    expect(res.strategyUsed).toBe('urp');
    expect(res.schedules).toHaveLength(3);
    expect(res.extractedTimeSlots).toHaveLength(2);
    expect(res.extractedTimeSlots?.[0]).toMatchObject({
      index: 1,
      start: '08:00',
      end: '08:45',
    });
    const thuCourses = res.schedules.filter((s) => s.dayOfWeek === 4);
    expect(thuCourses).toHaveLength(2);
    expect(thuCourses.map((c) => res.courses.find((x) => x.id === c.courseId)?.name)).toEqual([
      '建筑环境与能源应用专业导论_01',
      '机械图学B(1)_03',
    ]);
  });

  it('parses URP #infoTable with rowspan multi-session inheritance and "/" delimited time/location', () => {
    const infoTableHtml = `
      <table>
        <thead>
          <tr>
            <th>课程号</th><th>课程名</th><th>课序号</th><th>学分</th><th>教师</th><th>时间</th><th>地点</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td rowspan="2">001111</td>
            <td rowspan="2">大学英语(1)</td>
            <td rowspan="2">42</td>
            <td rowspan="2">3</td>
            <td rowspan="2">张晓杰*</td>
            <td>4-15周 / 星期一 / 5-6节</td>
            <td>校本部 / 行知楼 / 901</td>
          </tr>
          <tr>
            <td>5-14周双周 / 星期四 / 5-6节</td>
            <td>校本部 / 文法楼 / 301</td>
          </tr>
        </tbody>
      </table>
    `;
    const res = parseScheduleHtml(infoTableHtml);
    expect(res.strategyUsed).toBe('flat_table');
    expect(res.schedules).toHaveLength(2);
    expect(res.schedules[0]).toMatchObject({
      dayOfWeek: 1,
      startSlot: 5,
      endSlot: 6,
      location: '校本部 行知楼 901',
    });
    expect(res.schedules[1]).toMatchObject({
      dayOfWeek: 4,
      startSlot: 5,
      endSlot: 6,
      location: '校本部 文法楼 301',
      weeks: [6, 8, 10, 12, 14],
    });
  });

  it('parses URP AJAX JSON and Zhengfang kbList JSON payloads directly', () => {
    const urpJson = JSON.stringify({
      xkxx: [
        {
          k1: {
            courseName: '工程热力学',
            attendClassTeacher: '李明*',
            timeAndPlaceList: [
              {
                classDay: 2,
                classSessions: 3,
                continuingSession: 2,
                weekDescription: '1-16周',
                campusName: '校本部',
                teachingBuildingName: '东配',
                classroomName: '206',
              },
            ],
          },
        },
      ],
    });
    const urpRes = parseScheduleHtml(urpJson);
    expect(urpRes.strategyUsed).toBe('json');
    expect(urpRes.schedules[0]).toMatchObject({
      dayOfWeek: 2,
      startSlot: 3,
      endSlot: 4,
      location: '校本部 东配 206',
    });

    const zfJson = JSON.stringify({
      kbList: [
        {
          kcmc: '数据结构',
          xm: '王五',
          xqj: '3',
          jcs: '5-6',
          zcd: '2-14周(双)',
          xqmc: '南校区',
          cdmc: '信工楼302',
        },
      ],
    });
    const zfRes = parseScheduleHtml(zfJson);
    expect(zfRes.strategyUsed).toBe('json');
    expect(zfRes.schedules[0]).toMatchObject({
      dayOfWeek: 3,
      startSlot: 5,
      endSlot: 6,
      weeks: [2, 4, 6, 8, 10, 12, 14],
      location: '南校区 信工楼302',
    });
  });

  it('parses Kingosoft (青果) and Zhengfang #kbgrid_table_0 multi-course cells', () => {
    const kingosoftHtml = `
      <table id="mytable">
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th></tr>
        <tr>
          <td>1-2节</td>
          <td>大学物理(A)<br>赵六<br>1-16周[1-2节]<br>理科楼201</td>
          <td>线性代数<br>陈七<br>[2-12双周]1-2节<br>公共楼105</td>
          <td></td>
        </tr>
      </table>
    `;
    const ksRes = parseScheduleHtml(kingosoftHtml);
    expect(ksRes.schedules).toHaveLength(2);
    expect(ksRes.schedules[1].weeks).toEqual([2, 4, 6, 8, 10, 12]);
    expect(ksRes.schedules[1].startSlot).toBe(1);
    expect(ksRes.schedules[1].endSlot).toBe(2);

    const zfGridHtml = `
      <table id="kbgrid_table_0">
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th></tr>
        <tr>
          <td>1-2</td>
          <td>
            <div class="timetable_con"><span>概率论</span><span>周八</span><span>1-8周</span><span>教A101</span></div>
            <div class="timetable_con"><span>计算机网络</span><span>吴九</span><span>9-16周</span><span>教B202</span></div>
          </td>
          <td></td><td></td>
        </tr>
      </table>
    `;
    const zfRes = parseScheduleHtml(zfGridHtml);
    expect(zfRes.strategyUsed).toBe('zhengfang');
    expect(zfRes.schedules).toHaveLength(2);
  });

  it('parses Shuwei / EAMS <script> TaskActivity bitmap timetables', () => {
    const eamsHtml = `
      <html><body>
        <script>
          var unitCount = 12;
          var actTeacherName = [];
          actTeacherName.push("林教授");
          activity = new TaskActivity("101", actTeacherName.join(","), "CS201", "编译原理(CS201)", "502", "逸夫楼502", "0111111110000000");
          index = 0 * unitCount + 0;
          table0.activities[index][table0.activities[index].length] = activity;
          index = 0 * unitCount + 1;
          table0.activities[index][table0.activities[index].length] = activity;
        </script>
      </body></html>
    `;
    const res = parseScheduleHtml(eamsHtml);
    expect(res.strategyUsed).toBe('eams');
    expect(res.courses[0].name).toBe('编译原理(CS201)');
    expect(res.schedules[0]).toMatchObject({
      dayOfWeek: 1,
      startSlot: 1,
      endSlot: 2,
      teacher: '林教授',
      location: '逸夫楼502',
      weeks: [1, 2, 3, 4, 5, 6, 7, 8],
    });

    const extractedRes = parseExtractedPayload({
      pageUrl: 'https://eams.example.edu.cn/courseTableForStd.action',
      tablesHtml: [],
      fallbackHtml: eamsHtml,
    });
    expect(extractedRes.schedules).toHaveLength(1);
  });

  it('supports bracketed clock-range slot labels and side-by-side dual courses in PDF text grids', () => {
    const res = reconstructScheduleFromPdfPages([
      {
        pageIndex: 0,
        width: 800,
        height: 600,
        items: [
          { str: '节次', x: 30, y: 550, width: 40, height: 12 },
          { str: '星期一', x: 140, y: 550, width: 45, height: 12 },
          { str: '星期二', x: 300, y: 550, width: 45, height: 12 },
          { str: '星期三', x: 460, y: 550, width: 45, height: 12 },
          { str: '星期四', x: 620, y: 550, width: 45, height: 12 },

          { str: '第一节(08:00-08:45)', x: 15, y: 470, width: 90, height: 10 },
          // Dual courses side-by-side in Tuesday (centered around x=322)
          { str: '专业导论', x: 260, y: 480, width: 42, height: 10 },
          { str: '王老师', x: 260, y: 465, width: 32, height: 10 },
          { str: '16-17周', x: 260, y: 450, width: 36, height: 10 },
          { str: '1-2节', x: 260, y: 435, width: 26, height: 10 },
          { str: '西配403', x: 260, y: 420, width: 36, height: 10 },

          { str: '机械图学', x: 350, y: 480, width: 42, height: 10 },
          { str: '童老师', x: 350, y: 465, width: 32, height: 10 },
          { str: '6-15周', x: 350, y: 450, width: 32, height: 10 },
          { str: '1-2节', x: 350, y: 435, width: 26, height: 10 },
          { str: '东配204', x: 350, y: 420, width: 36, height: 10 },
        ],
      },
    ]);
    expect(res.strategyUsed).toBe('pdf');
    expect(res.schedules).toHaveLength(2);
    expect(res.extractedTimeSlots?.[0]).toMatchObject({
      index: 1,
      start: '08:00',
      end: '08:45',
    });
  });

  it('normalizes OCR artifacts and segments synthetic grid RGBA image without trailing table bleed', () => {
    expect(normalizeOcrText('4 一 1 5 周')).toBe('4-15周');
    expect(normalizeOcrText('3 一 4 节')).toBe('3-4节');
    expect(normalizeOcrText('第 一 节 （ 08 ： 00 ． 08 ： 45 ）')).toBe(
      '第 一 节 (08:00-08:45)'
    );

    // Draw a synthetic 700x360 white RGBA canvas with main 3-row x 5-col grid + internal split + trailing gap
    const W = 700;
    const H = 360;
    const rgba = new Uint8ClampedArray(W * H * 4);
    rgba.fill(255);

    const drawH = (y: number, x0: number, x1: number) => {
      for (let x = x0; x <= x1; x++) {
        for (let dy = 0; dy <= 1; dy++) {
          const i = ((y + dy) * W + x) * 4;
          rgba[i] = 180;
          rgba[i + 1] = 180;
          rgba[i + 2] = 180;
        }
      }
    };
    const drawV = (x: number, y0: number, y1: number) => {
      for (let y = y0; y <= y1; y++) {
        for (let dx = 0; dx <= 1; dx++) {
          const i = (y * W + (x + dx)) * 4;
          rgba[i] = 180;
          rgba[i + 1] = 180;
          rgba[i + 2] = 180;
        }
      }
    };

    // Main table y=10..250: row0=10..50, row1=50..150, row2=150..250
    [10, 50, 150, 250].forEach((y) => drawH(y, 10, 690));
    const vxList = [10, 110, 255, 400, 545, 690];
    vxList.forEach((x) => drawV(x, 10, 250));
    // Internal vertical split in Tuesday row1 (x=255..400 -> split at 327)
    drawV(327, 50, 150);

    // Trailing summary table after a gap y=280..340 (different columns, should be ignored)
    drawH(280, 10, 690);
    drawH(340, 10, 690);
    drawV(10, 280, 340);
    drawV(690, 280, 340);

    const grid = detectMainTableGrid(rgba, W, H);
    expect(grid.hasGrid).toBe(true);
    expect(grid.tableBottom).toBeLessThanOrEqual(252);

    const findCell = (r: number, c: number, sc = 0) =>
      grid.cells.find((x) => x.rowIdx === r && x.colIdx === c && x.subColIdx === sc)!;

    // Mock OCR placements & lines
    const placements: SpriteCellPlacement[] = [];
    const lines: NativeOcrLine[] = [];
    let sheetY = 20;
    const addCellOcr = (
      cell: ReturnType<typeof findCell>,
      textLines: string[]
    ) => {
      placements.push({
        cell,
        sheetIndex: 0,
        dstX: 20,
        dstY: sheetY,
        dstW: 300,
        dstH: 120,
      });
      textLines.forEach((t, idx) => {
        const y = sheetY + 10 + idx * 18;
        lines.push({
          text: t,
          words: [{ text: t, x: 30, y, width: t.length * 10, height: 14 }],
        });
      });
      sheetY += 130;
    };

    addCellOcr(findCell(0, 0), ['节次/时间']);
    addCellOcr(findCell(0, 1), ['星', '期', '一'].length ? ['星期一'] : []);
    addCellOcr(findCell(0, 2), ['星期二']);
    addCellOcr(findCell(0, 3), ['星期三']);
    addCellOcr(findCell(0, 4), ['星期四']);

    addCellOcr(findCell(1, 0), ['第一节(08:00-08:45)']);
    addCellOcr(findCell(1, 2, 0), ['导论', '王宇*', '16-17周', '1-2节', '西配403']);
    addCellOcr(findCell(1, 2, 1), ['机械图学', '童磊*', '6-15周', '1-2节', '东配204']);

    const html = reconstructHtmlFromOcrCells(
      grid,
      [{ sheetIndex: 0, lines }],
      placements
    );
    const parsed = parseScheduleHtml(html);
    expect(parsed.schedules).toHaveLength(2);
    expect(parsed.extractedTimeSlots?.[0]).toMatchObject({
      index: 1,
      start: '08:00',
      end: '08:45',
    });
  });

  it('validates Electron extract-script.cjs syntax and DOM extraction execution', () => {
    const req = createRequire(import.meta.url);
    const { EXTRACTION_SCRIPT, DIAGNOSTIC_SCRIPT } = req(
      path.resolve(process.cwd(), 'electron/extract-script.cjs')
    ) as { EXTRACTION_SCRIPT: string; DIAGNOSTIC_SCRIPT: string };

    expect(() => new Function(EXTRACTION_SCRIPT)).not.toThrow();
    expect(() => new Function(DIAGNOSTIC_SCRIPT)).not.toThrow();

    document.body.innerHTML = `
      <table id="courseTable">
        <tr><th>节次/时间</th><th>星期一</th><th>星期二</th></tr>
        <tr><td>第一节(08:00-08:45)</td><td id="1_1"><div class="class_div" classnum="2"><p>高等数学</p><p>尚老师</p><p>1-16周</p><p>东配206</p></div></td><td></td></tr>
      </table>
    `;
    const result = (0, eval)(EXTRACTION_SCRIPT) as {
      tablesHtml: string[];
      totalTables: number;
    };
    expect(result.tablesHtml.length).toBeGreaterThanOrEqual(1);
    document.body.innerHTML = '';
  });

  it('parses jwxs-diagnostic-snapshot.json payloads cleanly without misaligning 16-col #infoTable', () => {
    const courseTable = `
      <table id="courseTable">
        <tr><th colspan="2">节次/时间</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
        <tr>
          <th rowspan="2">上午</th>
          <th>第一节(08:00-08:45)</th>
          <td id="1_1"><div class="class_div" classnum="2"><p>思政</p><p>张老师*</p><p>4-13周</p><p>1-2节</p><p>东配506</p></div></td>
          <td></td><td></td><td></td>
          <td id="5_1"><div class="class_div" classnum="2"><p>思政</p><p>张老师*</p><p>4-13周</p><p>1-2节</p><p>东配506</p></div></td>
        </tr>
        <tr><th>第二节(08:50-09:35)</th><td></td><td></td><td></td><td></td><td></td></tr>
      </table>
    `;
    const infoTable = `
      <table>
        <thead>
          <tr>
            <th>课程号</th><th>课程名</th><th>教学日历</th><th>教学大纲</th><th>课序号</th><th>学分</th>
            <th>课程属性</th><th>课程类别</th><th>考试类型</th><th>教师</th><th>修读方式</th><th>选课状态</th>
            <th>排课备注</th><th>QQ/微信群</th><th>时间</th><th>地点</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td rowspan="2">10121001</td><td rowspan="2">思政</td><td rowspan="2"><a>张宏瑾</a></td><td rowspan="2">大纲</td>
            <td rowspan="2">01</td><td rowspan="2">3.0</td><td rowspan="2">必修</td><td rowspan="2">公共课</td><td rowspan="2">考试</td>
            <td rowspan="2">张老师*</td><td rowspan="2">正常</td><td rowspan="2">置入</td><td rowspan="2"></td><td rowspan="2"></td>
            <td>4-13周 / 星期一 / 1-2节</td><td>校本部 / 东配 / 506</td>
          </tr>
          <tr>
            <td>4-13周 / 星期五 / 1-2节</td><td>校本部 / 东配 / 506</td>
          </tr>
        </tbody>
      </table>
    `;

    // Verify 16-column wide #infoTable parses as flat_table, not vertical_list
    const flatRes = parseScheduleHtml(infoTable);
    expect(flatRes.strategyUsed).toBe('flat_table');
    expect(flatRes.schedules).toHaveLength(2);
    expect(flatRes.courses.map((c) => c.name)).toEqual(['思政']);

    // Verify diagnostic snapshot JSON selects the #courseTable with extractedTimeSlots
    const snapshotJson = JSON.stringify({
      pageUrl: 'https://jwxs.tcu.edu.cn/student/courseSelect/thisSemesterCurriculum/index',
      title: '本学期课程表',
      framesCount: 1,
      sanitizedTablesHtml: [courseTable, infoTable],
    });
    const snapRes = parseScheduleHtml(snapshotJson);
    expect(snapRes.strategyUsed).toBe('urp');
    expect(snapRes.extractedTimeSlots).toHaveLength(2);
    expect(snapRes.courses.map((c) => c.name)).toEqual(['思政']);
  });

  it('extracts and executes Android JwxsWebViewActivity DIAGNOSTIC_JS with masking and iframe support', () => {
    const javaSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'android/app/src/main/java/edu/campusflow/app/JwxsWebViewActivity.java'
      ),
      'utf8'
    );
    const declMatch = javaSource.match(
      /private static final String DIAGNOSTIC_JS =\s*([\s\S]*?);\n/
    );
    expect(declMatch).not.toBeNull();

    const segments = Array.from(
      declMatch![1].matchAll(/"((?:\\.|[^"\\])*)"/g)
    ).map((m) =>
      m[1].replace(/\\(.)/g, (_, ch) => {
        if (ch === 'n') return '\n';
        if (ch === 'r') return '\r';
        if (ch === 't') return '\t';
        return ch;
      })
    );
    expect(segments.length).toBeGreaterThan(5);

    const diagnosticJs = segments.join('');
    expect(() => new Function(diagnosticJs)).not.toThrow();

    document.body.innerHTML = `
      <div>学号：2023123456 姓名：张三 电话：13800138000</div>
      <iframe id="childFrame"></iframe>
    `;
    const iframe = document.getElementById('childFrame') as HTMLIFrameElement;
    const childDoc = iframe.contentDocument!;
    childDoc.open();
    childDoc.write(`
      <table id="courseTable">
        <caption>编号 2023998877 学号：2023123456 姓名：张三 电话：13800138000</caption>
        <tr><th>节次/时间</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
        <tr>
          <td>第一节(08:00-08:45)</td>
          <td id="1_1">
            <div class="class_div" classnum="2">
              <p>高等数学</p><p>尚老师</p><p>1-16周</p><p>东配206</p>
            </div>
          </td>
          <td></td><td></td><td></td><td></td>
        </tr>
      </table>
    `);
    childDoc.close();

    const rawJson = (0, eval)(diagnosticJs) as string;
    const snapshot = JSON.parse(rawJson) as {
      pageUrl: string;
      title: string;
      framesCount: number;
      sanitizedTablesHtml: string[];
    };

    expect(snapshot.framesCount).toBeGreaterThanOrEqual(2);
    expect(snapshot.sanitizedTablesHtml).toHaveLength(1);
    const tableHtml = snapshot.sanitizedTablesHtml[0];
    expect(tableHtml).not.toContain('2023123456');
    expect(tableHtml).not.toContain('13800138000');
    expect(tableHtml).not.toContain('张三');
    expect(tableHtml).toContain('[ID_MASKED]');
    expect(tableHtml).toContain('[MASKED]');

    const parsed = parseScheduleHtml(rawJson);
    expect(parsed.strategyUsed).toBe('urp');
    expect(parsed.courses.map((c) => c.name)).toContain('高等数学');
    expect(parsed.schedules[0]).toMatchObject({
      dayOfWeek: 1,
      startSlot: 1,
      endSlot: 2,
    });
    document.body.innerHTML = '';
  });

  it('parses Zhengfang #kbgrid_table_0 .timetable_con icon-labeled cards with PUA noise cleanup', () => {
    const html = `
      <table id="kbgrid_table_0">
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th></tr>
        <tr>
          <td>1-2</td>
          <td id="1-1">
            <div class="timetable_con">
              <span class="title">\uE012 软件工程导论</span>
              <p><span title="节/周"></span>(1-3节)2-4周(双),7-10周</p>
              <p><span data-original-title="上课地点"></span>\uE015 第一教学楼 302</p>
              <p><span title="教师"></span>陈老师</p>
            </div>
          </td>
          <td></td><td></td>
        </tr>
      </table>
    `;
    const res = parseScheduleHtml(html);
    expect(res.strategyUsed).toBe('zhengfang');
    expect(res.courses[0].name).toBe('软件工程导论');
    expect(res.schedules[0]).toMatchObject({
      dayOfWeek: 1,
      startSlot: 1,
      endSlot: 3,
      location: '第一教学楼 302',
      teacher: '陈老师',
      weeks: [2, 4, 7, 8, 9, 10],
    });
  });

  it('isolates nested sub-tables inside cells and keeps segment-scoped odd/even weeks', () => {
    expect(parseWeekExpression('1-6周,8-14周(双)')).toEqual([
      1, 2, 3, 4, 5, 6, 8, 10, 12, 14,
    ]);
    expect(parseWeekExpression('2-4周(双),7-10周,12-13周')).toEqual([
      2, 4, 7, 8, 9, 10, 12, 13,
    ]);

    const nestedHtml = `
      <table id="courseTable">
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th></tr>
        <tr>
          <td>第一节</td>
          <td>
            <div class="class_div" classnum="2">
              <p>数据结构</p><p>刘老师</p><p>1-6周,8-14周(双)</p><p>实验楼201</p>
            </div>
            <table><tr><td>内部附表1</td></tr><tr><td>内部附表2</td></tr></table>
          </td>
          <td></td><td></td>
        </tr>
        <tr>
          <td>第三节</td>
          <td></td>
          <td>
            <div class="class_div" classnum="2">
              <p>操作系统</p><p>周老师</p><p>1-16周</p><p>主楼405</p>
            </div>
          </td>
          <td></td>
        </tr>
      </table>
    `;
    const res = parseScheduleHtml(nestedHtml);
    expect(res.schedules).toHaveLength(2);
    const ds = res.schedules.find((s) =>
      res.courses.find((c) => c.id === s.courseId)?.name === '数据结构'
    );
    const os = res.schedules.find((s) =>
      res.courses.find((c) => c.id === s.courseId)?.name === '操作系统'
    );
    expect(ds?.weeks).toEqual([1, 2, 3, 4, 5, 6, 8, 10, 12, 14]);
    expect(os?.startSlot).toBe(3);
  });

  it('supports BOM, fenced JSON, base.apk rows, compatible cells, AppState backups, and nested API wrappers', () => {
    // 1. BOM + Markdown fenced base.apk rows JSON
    const fencedRows =
      '\uFEFF```json\n' +
      JSON.stringify({
        complete: true,
        term: '2026-2027学年第1学期',
        rows: [
          {
            name: '大学物理 [ID_MASKED]',
            day: 2,
            timing: '(3-4节)2-4周(双),7-9周',
            location: '南区A204',
            teacher: '赵老师',
          },
        ],
      }) +
      '\n```';
    const rowsRes = parseScheduleHtml(fencedRows);
    expect(rowsRes.strategyUsed).toBe('json');
    expect(rowsRes.courses[0].name).toBe('大学物理');
    expect(rowsRes.schedules[0]).toMatchObject({
      dayOfWeek: 2,
      startSlot: 3,
      endSlot: 4,
      weeks: [2, 4, 7, 8, 9],
      location: '南区A204',
      teacher: '赵老师',
    });

    // 2. Compatible cells JSON
    const cellsJson = JSON.stringify({
      detected: true,
      format: 'generic',
      cells: [
        {
          day: 4,
          period: '5-6',
          text: '\uE005概率论\n孙老师\n1-12周\n教学楼B108',
        },
      ],
    });
    const cellsRes = parseScheduleHtml(cellsJson);
    expect(cellsRes.strategyUsed).toBe('json');
    expect(cellsRes.courses[0].name).toBe('概率论');
    expect(cellsRes.schedules[0]).toMatchObject({
      dayOfWeek: 4,
      startSlot: 5,
      endSlot: 6,
      location: '教学楼B108',
      teacher: '孙老师',
    });

    // 3. AppState backup JSON
    const backupJson = JSON.stringify({
      version: 1,
      activeTimetableId: 'tt-main',
      timetables: [
        {
          id: 'tt-main',
          name: '主课表',
          semester: {
            name: '2026秋',
            startDate: '2026-09-01',
            totalWeeks: 16,
            timeSlots: [{ index: 1, start: '08:00', end: '08:45', period: 'morning' }],
          },
          courses: [{ id: 'c1', name: '数值分析', teacher: '吴老师', color: 'sakiko', source: 'manual' }],
          schedules: [
            {
              id: 's1',
              courseId: 'c1',
              dayOfWeek: 5,
              startSlot: 1,
              endSlot: 2,
              location: '理学楼301',
              teacher: '吴老师',
              weeks: [1, 2, 3, 4],
            },
          ],
          overrides: [],
          daySwaps: [],
          exams: [],
          createdAt: '2026-09-01T00:00:00Z',
        },
      ],
      courses: [],
      schedules: [],
    });
    const backupRes = parseScheduleHtml(backupJson);
    expect(backupRes.strategyUsed).toBe('json');
    expect(backupRes.courses[0].name).toBe('数值分析');
    expect(backupRes.extractedTimeSlots?.[0]).toMatchObject({ index: 1, start: '08:00' });

    // 4. Nested API wrapper { code: 200, data: { kbList: [...] } }
    const wrappedApi = JSON.stringify({
      code: 200,
      data: {
        kbList: [
          {
            kcmc: '离散数学',
            xqj: '3',
            jcs: '7-8',
            zcd: '1-16周',
            cdmc: '教C202',
            xm: '马老师',
          },
        ],
      },
    });
    const apiRes = parseScheduleHtml(wrappedApi);
    expect(apiRes.strategyUsed).toBe('json');
    expect(apiRes.courses[0].name).toBe('离散数学');
    expect(apiRes.schedules[0]).toMatchObject({ dayOfWeek: 3, startSlot: 7, endSlot: 8 });
  });

  it('validates prioritized table scoring & login detection across Electron and Android browser scripts', () => {
    const req = createRequire(import.meta.url);
    const { EXTRACTION_SCRIPT, DIAGNOSTIC_SCRIPT } = req(
      path.resolve(process.cwd(), 'electron/extract-script.cjs')
    ) as { EXTRACTION_SCRIPT: string; DIAGNOSTIC_SCRIPT: string };

    expect(() => new Function(EXTRACTION_SCRIPT)).not.toThrow();
    expect(() => new Function(DIAGNOSTIC_SCRIPT)).not.toThrow();

    // Login page marker check
    document.body.innerHTML = `<form><input name="username"/><input type="password"/></form>`;
    const loginRes = (0, eval)(EXTRACTION_SCRIPT) as {
      tablesHtml: string[];
      rawText: string;
      isLoginPage?: boolean;
    };
    expect(loginRes.tablesHtml).toHaveLength(0);
    expect(loginRes.isLoginPage).toBe(true);
    expect(loginRes.rawText).toBe('');

    // 11 leading filler tables followed by the real #courseTable must NOT crowd out #courseTable
    const fillerTables = Array.from({ length: 11 }, (_, i) =>
      `<table><tr><td>系统菜单说明第${i + 1}区块，包含足够超过四十个字符的布局文字用于干扰前几项截取</td></tr></table>`
    ).join('\n');
    const realTable = `
      <table id="courseTable">
        <tr><th>节次/时间</th><th>星期一</th><th>星期二</th><th>星期三</th></tr>
        <tr><td>第一节(08:00-08:45)</td><td id="1_1"><div class="class_div" classnum="2"><p>线代</p><p>王老师</p><p>1-16周</p><p>A101</p></div></td><td></td><td></td></tr>
      </table>
    `;
    document.body.innerHTML = fillerTables + realTable;

    const diagElectron = (0, eval)(DIAGNOSTIC_SCRIPT) as { sanitizedTablesHtml: string[] };
    expect(diagElectron.sanitizedTablesHtml.some((h) => h.includes('id="courseTable"'))).toBe(true);

    // Also verify Android EXTRACTION_JS & DIAGNOSTIC_JS compile and prioritize #courseTable
    const javaSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'android/app/src/main/java/edu/campusflow/app/JwxsWebViewActivity.java'
      ),
      'utf8'
    );
    const extractJavaConst = (constName: string) => {
      const m = javaSource.match(
        new RegExp(`private static final String ${constName} =\\s*([\\s\\S]*?);\\n`)
      );
      expect(m).not.toBeNull();
      return Array.from(m![1].matchAll(/"((?:\\.|[^"\\])*)"/g))
        .map((seg) =>
          seg[1].replace(/\\(.)/g, (_, ch) => {
            if (ch === 'n') return '\n';
            if (ch === 'r') return '\r';
            if (ch === 't') return '\t';
            return ch;
          })
        )
        .join('');
    };

    const androidExtractJs = extractJavaConst('EXTRACTION_JS');
    const androidDiagJs = extractJavaConst('DIAGNOSTIC_JS');
    expect(() => new Function(androidExtractJs)).not.toThrow();
    expect(() => new Function(androidDiagJs)).not.toThrow();

    const androidDiagJson = (0, eval)(androidDiagJs) as string;
    const androidDiagParsed = JSON.parse(androidDiagJson) as { sanitizedTablesHtml: string[] };
    expect(androidDiagParsed.sanitizedTablesHtml[0]).toContain('id="courseTable"');

    // Verify Android cookie export/import hooks exist
    expect(javaSource).toContain('exportCookiesToJson');
    expect(javaSource).toContain('showImportCookiesDialog');
    expect(javaSource).toContain('applyImportedCookies');

    document.body.innerHTML = '';
  });

  it('supports >12 slots, custom 早读/晚读 labels, overlapping period times, and custom schedule times', () => {
    const customSlots: TimeSlot[] = [
      { index: 0, start: '07:20', end: '07:50', period: 'morning', label: '早读' },
      { index: 1, start: '08:00', end: '08:45', period: 'morning' },
      { index: 2, start: '08:55', end: '09:40', period: 'morning' },
      { index: 13, start: '21:10', end: '21:40', period: 'evening', label: '晚读' },
      { index: 14, start: '21:10', end: '21:55', period: 'evening', label: '自由自习' },
    ];

    expect(formatSlotLabel(customSlots[0])).toBe('早读');
    expect(formatSlotLabel(customSlots[1])).toBe('第 1 节');
    expect(formatSlotRangeLabel(customSlots, 0, 1)).toBe('早读 ~ 第 1 节');
    expect(getSlotVisualSpan(customSlots, 0, 1)).toEqual({
      startRow: 1,
      endRow: 2,
    });
    expect(getSlotVisualSpan(customSlots, 13, 14)).toEqual({
      startRow: 4,
      endRow: 5,
    });

    const scheduleWithOverride: CourseSchedule = {
      id: 'sch-1',
      courseId: 'c1',
      dayOfWeek: 1,
      startSlot: 13,
      endSlot: 13,
      customStartTime: '21:05',
      customEndTime: '21:35',
      location: '图书馆',
      teacher: '',
      weeks: [1, 2],
    };
    expect(
      getSlotTimes(
        customSlots,
        13,
        13,
        scheduleWithOverride.customStartTime,
        scheduleWithOverride.customEndTime
      )
    ).toEqual({
      startTime: '21:05',
      endTime: '21:35',
    });
    expect(getSlotTimes(customSlots, 14, 14)).toEqual({
      startTime: '21:10',
      endTime: '21:55',
    });
  });

  it('plans and merges overlapping long-image OCR slices and skips mobile header lines in grid detection', () => {
    expect(planLongImageSlices(1200, 1400)).toEqual([{ y: 0, height: 1400 }]);

    const tallPlan = planLongImageSlices(1080, 3400, 1600, 160);
    expect(tallPlan.length).toBe(3);
    expect(tallPlan[0]).toEqual({ y: 0, height: 1600 });
    expect(tallPlan[tallPlan.length - 1].y + tallPlan[tallPlan.length - 1].height).toBe(3400);

    const merged = mergeSlicedOcrItems(
      [
        {
          sliceY: 0,
          sliceHeight: 1600,
          items: [
            { str: '高等数学', x: 180, y: 1600 - 1500, width: 80, height: 20 },
          ],
        },
        {
          sliceY: 1440,
          sliceHeight: 1600,
          items: [
            { str: '高等数学A', x: 185, y: 1600 - 60, width: 90, height: 20 },
            { str: '大学英语', x: 340, y: 1600 - 500, width: 80, height: 20 },
          ],
        },
      ],
      3400,
      160
    );
    expect(merged).toHaveLength(2);
    expect(merged.map((m) => m.str)).toEqual(['高等数学A', '大学英语']);
    expect(merged[0].y).toBe(3400 - 1500);
    expect(merged[1].y).toBe(3400 - (1440 + 500));

    // Grid detection should skip top status-bar / app-bar horizontal dividers (only outer edges, <5 vertical borders)
    const width = 500;
    const height = 360;
    const rgba = new Uint8ClampedArray(width * height * 4);
    rgba.fill(255);
    const drawHLine = (y: number, x0 = 20, x1 = 480) => {
      for (let x = x0; x <= x1; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = rgba[idx + 1] = rgba[idx + 2] = 180;
      }
    };
    const drawVLine = (x: number, y0: number, y1: number) => {
      for (let y = y0; y <= y1; y++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = rgba[idx + 1] = rgba[idx + 2] = 180;
      }
    };
    // Status bar / title banner at top (y=10, y=50) without table column lines
    drawHLine(10);
    drawHLine(50);
    // Actual weekday table starts at y=80 with header [80..120] and 2 data rows [120..220..320]
    drawHLine(80);
    drawHLine(120);
    drawHLine(220);
    drawHLine(320);
    for (const vx of [20, 80, 160, 240, 320, 400, 480]) {
      drawVLine(vx, 80, 320);
    }

    const grid = detectMainTableGrid(rgba, width, height);
    expect(grid.hasGrid).toBe(true);
    expect(grid.tableTop).toBeGreaterThanOrEqual(75);
    expect(grid.cells.length).toBeGreaterThanOrEqual(12);
    expect(Math.min(...grid.cells.map((c) => c.y))).toBeGreaterThanOrEqual(75);
  });

  it('parses electron/importer-bar.html inline script cleanly and wires all navigation & cookie buttons', async () => {
    const html = fs.readFileSync(
      path.resolve(process.cwd(), 'electron/importer-bar.html'),
      'utf8'
    );
    const bodyMatch = html.match(/<body>([\s\S]*?)<script>/i);
    const scriptMatches = Array.from(
      html.matchAll(/<script>([\s\S]*?)<\/script>/gi)
    );
    expect(bodyMatch).not.toBeNull();
    expect(scriptMatches.length).toBe(1);

    const inlineScript = scriptMatches[0][1];
    expect(() => new Function(inlineScript)).not.toThrow();

    const mockApi = {
      navigate: vi.fn(),
      goBack: vi.fn(),
      goForward: vi.fn(),
      reload: vi.fn(),
      goHome: vi.fn(),
      extractSchedule: vi.fn(),
      exportDiagnostic: vi.fn(),
      exportHtml: vi.fn().mockResolvedValue({ ok: true, filePath: 'D:\\jwxs-timetable.html' }),
      togglePanel: vi.fn().mockResolvedValue({ ok: true }),
      getAccountState: vi.fn().mockResolvedValue({
        keepLoginSession: true,
        autoFill: true,
        currentHost: 'jwxs.tcu.edu.cn',
        accounts: [],
      }),
      setPrefs: vi.fn().mockResolvedValue({ keepLoginSession: true, autoFill: true }),
      clearSession: vi.fn().mockResolvedValue({ ok: true }),
      saveAccount: vi.fn().mockResolvedValue({ ok: true, accounts: [] }),
      capturePageAccount: vi.fn().mockResolvedValue({ ok: true, accounts: [] }),
      deleteAccount: vi.fn().mockResolvedValue({ ok: true, accounts: [] }),
      fillAccount: vi.fn().mockResolvedValue({ ok: true }),
      exportCookies: vi.fn().mockResolvedValue({ ok: true, count: 2 }),
      importCookies: vi.fn().mockResolvedValue({ ok: true, count: 2 }),
      onUrlChanged: vi.fn(),
      onStatus: vi.fn(),
    };

    document.body.innerHTML = bodyMatch![1];
    (window as unknown as { importerBarAPI?: typeof mockApi }).importerBarAPI =
      mockApi;

    (0, eval)(inlineScript);
    await new Promise((r) => setTimeout(r, 0));

    expect(mockApi.getAccountState).toHaveBeenCalledTimes(1);

    document.getElementById('btnBack')!.click();
    document.getElementById('btnReload')!.click();
    document.getElementById('btnExtract')!.click();
    document.getElementById('btnDiagnostic')!.click();
    document.getElementById('btnExportHtml')!.click();
    expect(mockApi.goBack).toHaveBeenCalledTimes(1);
    expect(mockApi.reload).toHaveBeenCalledTimes(1);
    expect(mockApi.extractSchedule).toHaveBeenCalledTimes(1);
    expect(mockApi.exportDiagnostic).toHaveBeenCalledTimes(1);
    expect(mockApi.exportHtml).toHaveBeenCalledTimes(1);

    document.getElementById('btnCookieQuick')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(mockApi.togglePanel).toHaveBeenCalledWith(true);
    expect(
      document.getElementById('accountPanel')!.classList.contains('open')
    ).toBe(true);

    document.getElementById('btnExportCookies')!.click();
    document.getElementById('btnCopyCookies')!.click();
    document.getElementById('btnImportCookies')!.click();
    const inpCookieText = document.getElementById(
      'inpCookieText'
    ) as HTMLInputElement;
    inpCookieText.value = 'JSESSIONID=abc123; route=xyz';
    document.getElementById('btnPasteImportCookies')!.click();
    await new Promise((r) => setTimeout(r, 10));

    expect(mockApi.exportCookies).toHaveBeenNthCalledWith(1);
    expect(mockApi.exportCookies).toHaveBeenNthCalledWith(2, { copyOnly: true });
    expect(mockApi.importCookies).toHaveBeenNthCalledWith(1);
    expect(mockApi.importCookies).toHaveBeenNthCalledWith(
      2,
      'JSESSIONID=abc123; route=xyz'
    );
    expect(inpCookieText.value).toBe('');

    delete (window as unknown as { importerBarAPI?: typeof mockApi }).importerBarAPI;
    document.body.innerHTML = '';
  });

  it('parses Guangxi Univ. of Chinese Medicine New Zhengfang 早读 stacked blocks without polluting teacher/location', () => {
    const makeBlock = (weeks: string, room: string, wrapCon = true) => {
      const inner = `
        <span class="title">早读(理论)</span>
        <p><span class="glyphicon glyphicon-time"></span>(${weeks.startsWith('(') ? weeks.slice(1) : '14-14节)' + weeks}</p>
        <p><span class="glyphicon glyphicon-map-marker"></span>${room}</p>
        <p><span class="glyphicon glyphicon-user"></span>管理员2</p>
        <p><span class="glyphicon glyphicon-home"></span>早读-0100</p>
        <p><span class="glyphicon glyphicon-home"></span>2026中医8班</p>
        <p><span class="glyphicon glyphicon-asterisk"></span>考查</p>
        <p><span class="glyphicon glyphicon-asterisk"></span></p>
        <p><span class="glyphicon glyphicon-asterisk"></span>讲课学时:20</p>
        <p><span class="glyphicon glyphicon-asterisk"></span>2</p>
        <p><span class="glyphicon glyphicon-asterisk"></span>38</p>
        <p><span class="glyphicon glyphicon-asterisk"></span>0</p>
      `;
      return wrapCon ? `<div class="timetable_con">${inner}</div>` : inner;
    };

    const gxtcmuHtml = `
      <table id="kbgrid_table_0">
        <thead>
          <tr><th>时间段</th><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th><th>星期六</th><th>星期日</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>早上</td>
            <td>早读</td>
            <td id="1-14">${makeBlock('7-17周', '仙葫校区 1-404')}</td>
            <td id="2-14"></td>
            <td id="3-14">
              ${makeBlock('7-12周', '仙葫校区 1-204')}
              ${makeBlock('13-14周,16-17周', '仙葫校区 2-405')}
              ${makeBlock('15周', '仙葫校区 未排地点')}
            </td>
            <td id="4-14"></td>
            <td id="5-14">${makeBlock('6-10周,12-17周', '仙葫校区 1-404')}</td>
            <td id="6-14"></td>
            <td id="7-14"></td>
          </tr>
        </tbody>
      </table>
    `;

    const res = parseScheduleHtml(gxtcmuHtml);
    expect(res.strategyUsed).toBe('zhengfang');
    expect(res.entries).toHaveLength(5);
    expect(res.extractedTimeSlots).toContainEqual({
      index: 0,
      start: '',
      end: '',
      period: 'morning',
      label: '早读',
    });

    for (const entry of res.entries) {
      expect(entry.name).toBe('早读(理论)');
      expect(entry.teacher).toBe('管理员2');
      expect(entry.startSlot).toBe(0);
      expect(entry.endSlot).toBe(0);
    }

    const wedEntries = res.entries.filter((e) => e.dayOfWeek === 3);
    expect(wedEntries).toHaveLength(3);
    expect(wedEntries.map((e) => e.location)).toEqual([
      '仙葫校区 1-204',
      '仙葫校区 2-405',
      '仙葫校区 未排地点',
    ]);
    expect(wedEntries[1].weeks).toEqual([13, 14, 16, 17]);
    expect(wedEntries[2].weeks).toEqual([15]);

    // Also verify flat stacked blocks without .timetable_con wrapper split cleanly
    const flatStackedHtml = `
      <table id="kbgrid_table_0">
        <tr><th>时间段</th><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th></tr>
        <tr>
          <td>早上</td><td>早读</td><td></td><td></td>
          <td>${makeBlock('7-12周', '仙葫校区 1-204', false)}${makeBlock('13-14周,16-17周', '仙葫校区 2-405', false)}${makeBlock('15周', '仙葫校区 未排地点', false)}</td>
        </tr>
      </table>
    `;
    const flatRes = parseScheduleHtml(flatStackedHtml);
    expect(flatRes.entries).toHaveLength(3);
    expect(flatRes.entries.every((e) => e.teacher === '管理员2' && e.startSlot === 0)).toBe(true);
  });

  it('preserves user slot order & user-filled times during import merge, handles unlabeled ICS, and verifies fallback diagnostic snapshot', () => {
    const base = createSampleState();
    // Custom order: slot 1, then a user-added 早读 (index 0) placed AFTER slot 1 with custom user-set times
    const customSlots: TimeSlot[] = [
      { index: 1, start: '08:00', end: '08:45', period: 'morning' },
      { index: 0, start: '07:15', end: '07:45', period: 'morning', label: '早读' },
      { index: 2, start: '08:55', end: '09:40', period: 'morning' },
    ];
    const customState = {
      ...base,
      semester: { ...base.semester, timeSlots: customSlots },
      timetables: (base.timetables ?? []).map((t) =>
        t.id === base.activeTimetableId
          ? { ...t, semester: { ...t.semester, timeSlots: customSlots } }
          : t
      ),
    };

    // Re-importing unlabeled 早读 (start: '', end: '') should keep user's custom order & 07:15-07:45 time
    const merged = applyImportToState(
      customState,
      [],
      [],
      {
        mode: 'clear_all',
        targetTimetable: 'current',
        extractedTimeSlots: [
          { index: 0, start: '', end: '', period: 'morning', label: '早读' },
        ],
      }
    );
    expect(merged.semester.timeSlots.map((s) => s.index)).toEqual([1, 0, 2]);
    expect(merged.semester.timeSlots[1]).toMatchObject({
      index: 0,
      start: '07:15',
      end: '07:45',
      label: '早读',
    });

    // Unlabeled 早读 slot should return empty times in getSlotTimes and still export valid ICS
    const unlabeledSlots: TimeSlot[] = [
      { index: 0, start: '', end: '', period: 'morning', label: '早读' },
    ];
    expect(getSlotTimes(unlabeledSlots, 0, 0)).toEqual({
      startTime: '',
      endTime: '',
    });
    const ics = exportToICS({
      ...base,
      semester: { ...base.semester, timeSlots: unlabeledSlots },
      courses: [
        { id: 'c-zr', name: '早读(理论)', teacher: '管理员2', color: 'sakiko', source: 'tcu_import' },
      ],
      schedules: [
        {
          id: 's-zr',
          courseId: 'c-zr',
          dayOfWeek: 1,
          startSlot: 0,
          endSlot: 0,
          location: '仙葫校区 1-404',
          teacher: '管理员2',
          weeks: [1],
        },
      ],
      exams: [],
    });
    expect(ics).toContain('SUMMARY:早读(理论)');
    expect(ics).toMatch(/DTSTART;TZID=Asia\/Shanghai:\d{8}T073000/);

    // Verify Android DIAGNOSTIC_JS falls back to masked body HTML when 0 <table> elements exist
    const javaSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'android/app/src/main/java/edu/campusflow/app/JwxsWebViewActivity.java'
      ),
      'utf8'
    );
    const diagMatch = javaSource.match(
      /private static final String DIAGNOSTIC_JS =\s*([\s\S]*?);\n/
    );
    expect(diagMatch).not.toBeNull();
    const diagJs = Array.from(diagMatch![1].matchAll(/"((?:\\.|[^"\\])*)"/g))
      .map((seg) =>
        seg[1].replace(/\\(.)/g, (_, ch) => {
          if (ch === 'n') return '\n';
          if (ch === 'r') return '\r';
          if (ch === 't') return '\t';
          return ch;
        })
      )
      .join('');
    expect(() => new Function(diagJs)).not.toThrow();

    document.body.innerHTML = `<div class="card-grid">编号 20263011834 学号：20263011834 高等数学 1-16周</div>`;
    const diagBodyFallback = JSON.parse((0, eval)(diagJs) as string) as {
      sanitizedTablesHtml: string[];
    };
    expect(diagBodyFallback.sanitizedTablesHtml).toHaveLength(1);
    expect(diagBodyFallback.sanitizedTablesHtml[0]).toContain('[ID_MASKED]');
    expect(diagBodyFallback.sanitizedTablesHtml[0]).toContain('[MASKED]');
    expect(diagBodyFallback.sanitizedTablesHtml[0]).not.toContain('20263011834');
    document.body.innerHTML = '';
  });

  it('parses New Zhengfang mobile #kblist_table list view including 早读 rows and divider headers', () => {
    const mobileListHtml = `
      <table id="kblist_table">
        <tbody>
          <tr class="active"><td colspan="2">星期一</td></tr>
          <tr>
            <td>早读</td>
            <td>
              <div class="timetable_con">
                <span class="title">早读(理论)</span>
                <p><span class="glyphicon glyphicon-time"></span>(14-14节)7-17周</p>
                <p><span class="glyphicon glyphicon-map-marker"></span>仙葫校区 1-404</p>
                <p><span class="glyphicon glyphicon-user"></span>管理员2</p>
                <p><span class="glyphicon glyphicon-home"></span>早读-0100</p>
              </div>
            </td>
          </tr>
          <tr>
            <td>1-2</td>
            <td>
              <div class="timetable_con">
                <span class="title">中医基础理论</span>
                <p><span class="glyphicon glyphicon-time"></span>(1-2节)1-16周</p>
                <p><span class="glyphicon glyphicon-map-marker"></span>仙葫校区 2-201</p>
                <p><span class="glyphicon glyphicon-user"></span>李老师</p>
              </div>
            </td>
          </tr>
          <tr class="active"><td colspan="2">星期三</td></tr>
          <tr>
            <td>3-4</td>
            <td>
              <div class="timetable_con">
                <span class="title">正常人体解剖学</span>
                <p><span class="glyphicon glyphicon-time"></span>(3-4节)2-15周</p>
                <p><span class="glyphicon glyphicon-map-marker"></span>明秀校区 实验楼101</p>
                <p><span class="glyphicon glyphicon-user"></span>王教授</p>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    `;
    const res = parseScheduleHtml(mobileListHtml);
    expect(res.strategyUsed).toBe('vertical_list');
    expect(res.entries).toHaveLength(3);
    expect(res.extractedTimeSlots).toEqual([
      { index: 0, start: '', end: '', period: 'morning', label: '早读' },
    ]);
    const zaodu = res.entries.find((e) => e.name.includes('早读'));
    expect(zaodu).toBeDefined();
    expect(zaodu!.dayOfWeek).toBe(1);
    expect(zaodu!.startSlot).toBe(0);
    expect(zaodu!.endSlot).toBe(0);
    expect(zaodu!.teacher).toBe('管理员2');
    expect(zaodu!.location).toBe('仙葫校区 1-404');

    const anatomy = res.entries.find((e) => e.name === '正常人体解剖学');
    expect(anatomy).toBeDefined();
    expect(anatomy!.dayOfWeek).toBe(3);
    expect(anatomy!.startSlot).toBe(3);
    expect(anatomy!.endSlot).toBe(4);
  });

  it('parses exported HTML with embedded #campusflow-captured-schedule JSON and diagnostic sanitizedApiJson', () => {
    const apiPayload = {
      xsxx: { XH: '20263011834', XM: '测试学生' },
      kbList: [
        {
          kcmc: '早读(理论)',
          xqj: '1',
          jcs: '14-14',
          zcd: '7-17周',
          xm: '管理员2',
          xqmc: '仙葫校区',
          cdmc: '1-404',
        },
        {
          kcmc: '经络腧穴学',
          xqj: '2',
          jcs: '1-2',
          zcd: '1-16周',
          xm: '张老师',
          xqmc: '仙葫校区',
          cdmc: '3-305',
        },
      ],
    };

    const exportedHtml = `<!doctype html><html><head><meta charset="UTF-8"></head><body>
      <div id="empty-shell">异步渲染占位页面</div>
      <script type="application/json" id="campusflow-captured-schedule">${JSON.stringify(apiPayload).replace(/<\//g, '<\\/')}</script>
    </body></html>`;

    const htmlRes = parseScheduleHtml(exportedHtml);
    expect(htmlRes.strategyUsed).toBe('json');
    expect(htmlRes.entries).toHaveLength(2);
    expect(htmlRes.extractedTimeSlots?.[0]).toMatchObject({
      index: 0,
      start: '',
      end: '',
      label: '早读',
    });
    expect(htmlRes.entries[0]).toMatchObject({
      name: '早读(理论)',
      dayOfWeek: 1,
      startSlot: 0,
      endSlot: 0,
    });

    // Diagnostic snapshot with nested layout table penalty + sanitizedApiJson
    const javaSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'android/app/src/main/java/edu/campusflow/app/JwxsWebViewActivity.java'
      ),
      'utf8'
    );
    const extractJavaConst = (constName: string) => {
      const m = javaSource.match(
        new RegExp(`private static final String ${constName} =\\s*([\\s\\S]*?);\\n`)
      );
      expect(m).not.toBeNull();
      return Array.from(m![1].matchAll(/"((?:\\.|[^"\\])*)"/g))
        .map((seg) =>
          seg[1].replace(/\\(.)/g, (_, ch) => {
            if (ch === 'n') return '\n';
            if (ch === 'r') return '\r';
            if (ch === 't') return '\t';
            return ch;
          })
        )
        .join('');
    };

    const androidExtractJs = extractJavaConst('EXTRACTION_JS');
    const androidDiagJs = extractJavaConst('DIAGNOSTIC_JS');
    const androidSnifferJs = extractJavaConst('AJAX_SNIFFER_JS');
    const androidExportHtmlJs = extractJavaConst('EXPORT_HTML_JS');
    expect(() => new Function(androidExtractJs)).not.toThrow();
    expect(() => new Function(androidDiagJs)).not.toThrow();
    expect(() => new Function(androidSnifferJs)).not.toThrow();
    expect(() => new Function(androidExportHtmlJs)).not.toThrow();

    document.body.innerHTML = `
      <table id="outerLayout">
        <tr><td>星期一</td><td>星期二</td><td>其他填充内容超过三十个字用来干扰外层容器表格评分逻辑测试用</td></tr>
        <tr><td colspan="3">
          <table id="kbgrid_table_0">
            <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th></tr>
            <tr><td>1-2</td><td><div class="timetable_con"><span class="title">伤寒论</span><p title="节/周">1-16周</p></div></td><td></td><td></td></tr>
          </table>
        </td></tr>
      </table>
    `;
    (window as unknown as { __campusCapturedPayloads?: string[] }).__campusCapturedPayloads = [
      JSON.stringify(apiPayload),
    ];

    const diagObj = JSON.parse((0, eval)(androidDiagJs) as string) as {
      sanitizedTablesHtml: string[];
      sanitizedApiJson?: string;
    };
    expect(diagObj.sanitizedTablesHtml[0]).toContain('id="kbgrid_table_0"');
    expect(diagObj.sanitizedApiJson).toContain('"kbList"');
    expect(diagObj.sanitizedApiJson).not.toContain('20263011834');
    expect(diagObj.sanitizedApiJson).toContain('管理员2');

    const parsedDiag = parseScheduleHtml(JSON.stringify(diagObj));
    expect(parsedDiag.entries.length).toBe(2);

    const exported = JSON.parse((0, eval)(androidExportHtmlJs) as string) as {
      ok: boolean;
      html: string;
      capturedApiJson: string;
    };
    expect(exported.ok).toBe(true);
    expect(exported.html).toContain('charset="UTF-8"');
    expect(exported.capturedApiJson).toContain('"kbList"');

    // Electron DIAGNOSTIC_SCRIPT also prioritizes inner #kbgrid_table_0 and keeps sanitizedApiJson
    const requireCjs = createRequire(import.meta.url);
    const { DIAGNOSTIC_SCRIPT } = requireCjs('../../../electron/extract-script.cjs') as {
      DIAGNOSTIC_SCRIPT: string;
    };
    const electronDiag = (0, eval)(DIAGNOSTIC_SCRIPT) as {
      sanitizedTablesHtml: string[];
      sanitizedApiJson?: string;
    };
    expect(electronDiag.sanitizedTablesHtml[0]).toContain('id="kbgrid_table_0"');
    expect(electronDiag.sanitizedApiJson).not.toContain('20263011834');
    expect(electronDiag.sanitizedApiJson).toContain('管理员2');

    delete (window as unknown as { __campusCapturedPayloads?: string[] }).__campusCapturedPayloads;
    document.body.innerHTML = '';
  });

  it('removes sample exams when removeSampleExams is enabled while preserving user-created exams', () => {
    const base = createSampleState(new Date('2026-12-08T09:00:00'));
    const userRealExam = {
      id: 'ex-real-1',
      title: '医古文期末考试',
      date: '2026-12-28',
      startTime: '09:00',
      endTime: '11:00',
      location: '仙葫教学楼 102',
      autoReminderMinutes: [1440],
      isSample: false,
    };
    const stateWithRealExam = {
      ...base,
      exams: [...base.exams, userRealExam],
      timetables: (base.timetables ?? []).map((tt) => ({
        ...tt,
        exams: [...tt.exams, userRealExam],
      })),
    };

    const importedCourse = [
      {
        id: 'c-real-1',
        name: '伤寒论',
        teacher: '张仲景',
        color: 'sakiko',
        source: 'tcu_import' as const,
      },
    ];
    const importedSched = [
      {
        id: 's-real-1',
        courseId: 'c-real-1',
        dayOfWeek: 1,
        startSlot: 1,
        endSlot: 2,
        location: '1-201',
        teacher: '张仲景',
        weeks: [1, 2, 3],
      },
    ];

    // Case 1: current timetable + removeSampleExams: true
    const afterCurrentClean = applyImportToState(
      stateWithRealExam,
      importedCourse,
      importedSched,
      {
        mode: 'clear_all',
        targetTimetable: 'current',
        removeSampleExams: true,
      }
    );
    expect(afterCurrentClean.exams.map((e) => e.id)).toEqual(['ex-real-1']);
    expect(
      afterCurrentClean.timetables?.every((tt) =>
        tt.exams.every((e) => e.id === 'ex-real-1')
      )
    ).toBe(true);

    // Case 2: new timetable + removeSampleExams: true cleans old timetable sample exams too
    const afterNewClean = applyImportToState(
      stateWithRealExam,
      importedCourse,
      importedSched,
      {
        mode: 'clear_all',
        targetTimetable: 'new',
        newTimetableName: '新学期',
        removeSampleExams: true,
      }
    );
    expect(afterNewClean.timetables?.[0].exams.map((e) => e.id)).toEqual([
      'ex-real-1',
    ]);
    expect(afterNewClean.exams).toEqual([]);

    // Case 3: removeSampleExams: false preserves sample exams
    const afterKeep = applyImportToState(
      stateWithRealExam,
      importedCourse,
      importedSched,
      {
        mode: 'clear_all',
        targetTimetable: 'current',
        removeSampleExams: false,
      }
    );
    expect(afterKeep.exams.map((e) => e.id)).toEqual([
      'ex-1',
      'ex-2',
      'ex-real-1',
    ]);
  });

  it('round-trips exported .ics timetables losslessly (continuous/odd-even weeks, 早读 custom slot, exam filtering)', () => {
    const base = createSampleState(new Date('2026-09-07T08:00:00'));
    const customSlots: TimeSlot[] = [
      { index: 0, start: '', end: '', period: 'morning', label: '早读' },
      ...base.semester.timeSlots,
    ];
    const roundTripState = {
      ...base,
      semester: {
        ...base.semester,
        startDate: '2026-09-07',
        totalWeeks: 16,
        timeSlots: customSlots,
      },
      courses: [
        {
          id: 'c-ics-1',
          name: '伤寒论',
          teacher: '张仲景',
          color: 'sakiko',
          source: 'custom' as const,
        },
        {
          id: 'c-ics-2',
          name: '中基双周实验',
          teacher: '李时珍',
          color: 'sky',
          source: 'custom' as const,
        },
        {
          id: 'c-ics-3',
          name: '早读(理论)',
          teacher: '管理员2',
          color: 'violet',
          source: 'custom' as const,
        },
      ],
      schedules: [
        {
          id: 's-ics-1',
          courseId: 'c-ics-1',
          dayOfWeek: 1,
          startSlot: 1,
          endSlot: 2,
          location: '仙葫校区 1-204',
          teacher: '张仲景',
          weeks: [1, 2, 3, 4, 5, 6, 7, 8],
        },
        {
          id: 's-ics-2',
          courseId: 'c-ics-2',
          dayOfWeek: 3,
          startSlot: 5,
          endSlot: 6,
          location: '实验楼 B301',
          teacher: '李时珍',
          weeks: [2, 4, 6, 8, 10, 12],
        },
        {
          id: 's-ics-3',
          courseId: 'c-ics-3',
          dayOfWeek: 2,
          startSlot: 0,
          endSlot: 0,
          location: '1-404',
          teacher: '管理员2',
          weeks: [7, 8, 9],
        },
      ],
      overrides: [],
      daySwaps: [],
    };

    const icsText = exportToICS(roundTripState);
    expect(icsText).toContain('X-CAMPUSFLOW-SEMESTER-START:2026-09-07');
    expect(icsText).toContain('X-CAMPUSFLOW-TIMESLOTS:');
    expect(icsText).toContain('X-CAMPUSFLOW-SLOTS:0,0');

    const parsedDirect = parseScheduleIcs(icsText);
    const parsedViaHtml = parseScheduleHtml(icsText);
    expect(parsedDirect.strategyUsed).toBe('ics');
    expect(parsedViaHtml.strategyUsed).toBe('ics');
    expect(parsedDirect.entries).toHaveLength(3);
    expect(parsedDirect.warnings.some((w) => w.includes('考试日程'))).toBe(true);
    expect(parsedDirect.extractedTimeSlots?.[0]).toMatchObject({
      index: 0,
      start: '',
      end: '',
      label: '早读',
    });

    const shl = parsedDirect.entries.find((e) => e.name === '伤寒论')!;
    expect(shl.dayOfWeek).toBe(1);
    expect(shl.startSlot).toBe(1);
    expect(shl.endSlot).toBe(2);
    expect(shl.weeks).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shl.teacher).toBe('张仲景');
    expect(shl.location).toBe('仙葫校区 1-204');

    const exp = parsedDirect.entries.find((e) => e.name === '中基双周实验')!;
    expect(exp.dayOfWeek).toBe(3);
    expect(exp.startSlot).toBe(5);
    expect(exp.endSlot).toBe(6);
    expect(exp.weeks).toEqual([2, 4, 6, 8, 10, 12]);

    const zr = parsedDirect.entries.find((e) => e.name === '早读(理论)')!;
    expect(zr.dayOfWeek).toBe(2);
    expect(zr.startSlot).toBe(0);
    expect(zr.endSlot).toBe(0);
    expect(zr.weeks).toEqual([7, 8, 9]);
  });

  it('imports standard third-party .ics files without X-CAMPUSFLOW-* headers (RRULE, EXDATE, UTC Z)', () => {
    const base = createSampleState(new Date('2026-09-07T08:00:00'));
    const refSemester = {
      startDate: '2026-09-07',
      totalWeeks: 20,
      timeSlots: base.semester.timeSlots,
    };

    // Standard iCalendar (e.g. WakeUp/Apple/Google Calendar export)
    // Event 1: Odd weeks starting Week 1 Wed (2026-09-09) 10:05-11:40 => slots 3-4, interval 2 count 4 -> weeks 1,3,5,7 minus EXDATE 2026-09-23 (week 3) -> 1,5,7
    // Event 2: UTC Z timestamp 2026-09-07T00:00:00Z = 08:00 UTC+8 => slots 1-2 on Mon Week 1
    const thirdPartyIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//External//Calendar//EN',
      'BEGIN:VEVENT',
      'UID:ext-1@wakeup.local',
      'DTSTART;TZID=Asia/Shanghai:20260909T100500',
      'DTEND;TZID=Asia/Shanghai:20260909T114000',
      'RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4',
      'EXDATE;TZID=Asia/Shanghai:20260923T100500',
      'SUMMARY:方剂学\\, 经典选读',
      'LOCATION:仙葫教学楼\\; 302室',
      'DESCRIPTION:任课教师：王教授 | 选修',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ext-2@wakeup.local',
      'DTSTART:20260907T000000Z',
      'DTEND:20260907T013500Z',
      'SUMMARY:高等数学',
      'LOCATION:东配206',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ext-exam@wakeup.local',
      'DTSTART;TZID=Asia/Shanghai:20261220T090000',
      'DTEND;TZID=Asia/Shanghai:20261220T110000',
      'SUMMARY:[考试] 期末测试',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const res = parseScheduleIcs(thirdPartyIcs, refSemester);
    expect(res.strategyUsed).toBe('ics');
    expect(res.entries).toHaveLength(2);

    const fjx = res.entries.find((e) => e.name.startsWith('方剂学'))!;
    expect(fjx.name).toBe('方剂学, 经典选读');
    expect(fjx.location).toBe('仙葫教学楼; 302室');
    expect(fjx.teacher).toBe('王教授');
    expect(fjx.dayOfWeek).toBe(3);
    expect(fjx.startSlot).toBe(3);
    expect(fjx.endSlot).toBe(4);
    expect(fjx.weeks).toEqual([1, 5, 7]);

    const math = res.entries.find((e) => e.name === '高等数学')!;
    expect(math.dayOfWeek).toBe(1);
    expect(math.startSlot).toBe(1);
    expect(math.endSlot).toBe(2);
    expect(math.weeks).toEqual([1]);
  });
});
