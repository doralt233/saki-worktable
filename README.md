# 小祥工作表（Saki Worktable）V2.2

面向大学生的跨平台 **课程表、考试安排与智能优先备忘录** 应用，基于 React + TypeScript + Tailwind CSS 构建核心界面，桌面端运行于 **Electron**（Windows），移动端运行于 **Capacitor + Android 原生能力**，双端共用业务逻辑与本地数据结构。

## 下载与安装（Releases）

前往 GitHub 发布页下载打包好的客户端或免安装绿色包：

- **发布页地址**：https://github.com/doralt233/saki-worktable/releases
- 包含文件：
  1. **Windows 电脑端安装程序**：`SakiWorktable-Setup-V2.2.exe`（NSIS 安装程序，支持自定义安装目录及创建桌面/开始菜单快捷方式）
  2. **Windows 安装后完整应用压缩包**：`SakiWorktable-V2.2-Windows-Portable.zip`（包含完整桌面运行时与程序目录，解压后直接运行 `小祥工作表.exe` 即可使用）
  3. **Android 手机端安装包**：`SakiWorktable-V2.2.apk`（Android 客户端独立安装包）

> 说明：Windows 端与 Android 端安装包独立分发，桌面端不包含内嵌 APK；应用内「设置 → 应用更新与客户端下载」支持多源静默检测、一键检查更新与多镜像应用内校验下载，也可直接跳转到 GitHub Releases 页面获取最新版。所有业务数据均保存在本地设备，仅在用户主动启用 AI 功能或检查更新时向相应服务发起请求。

---

## 界面预览

### 桌面端

| 今日专注 | 我的课表（周网格） |
| :---: | :---: |
| ![今日专注](docs/screenshots/today-desktop.png) | ![我的课表](docs/screenshots/timetable-desktop.png) |

| 智能备忘 | 成就复盘 |
| :---: | :---: |
| ![智能备忘](docs/screenshots/memo-desktop.png) | ![成就复盘](docs/screenshots/stats-desktop.png) |

### 移动端（Android / 窄屏适配）

<p align="center">
  <img src="docs/screenshots/timetable-mobile.png" alt="移动端课表视图" width="280" />
</p>

---

## 核心功能（V2.2）

1. **多校教务系统导入与课程/考试识别**
   - 内置教务浏览器窗口（桌面端 Electron `WebContentsView` + 移动端 Android `WebView`），支持保留登录态、Cookie 导入导出、网页原貌/亮色兼容显示、脱敏快照导出及网页 HTML 导出。
   - 多策略本地课表解析引擎：支持强智、正方、URP、树维与通用二维/列表课表，自动解析单双周、跳周、同格并排多门课及合并单元格，导入前支持可视化核对与批量清理示例考试。
   - 支持 **PDF、课表长图（离线 Windows WinRT / Android ML Kit OCR）及 `.ics` 日历** 双向导入导出。
   - 内置 **AI 课表识别与考试识别**：支持网页结构、表格文本、PDF 与图片识别；选用非视觉文本模型时自动先经本地 OCR 提取文字再交由 AI 结构化整理。

2. **自由课表与考试日程管理**
   - 支持多课表档案切换、新建、复制与管理。
   - 支持最多 **24 个自定义时段**（含早读、晚读、重叠时段与上移/下移位置调整），并提供夏令时 / 冬令时一键切换；移动端网格直接显示节次起止时间范围。
   - 支持单周临时调课 / 停课、节假日调休换课与完整考试安排管理（考场、座位号、倒计时及可选生成复习任务）。
   - 支持 **添加课程与考试相似重复检测**：新增或导入课程/考试时自动比对已有日程，检测到相似记录时提示直接替换更新或保留两者，避免误重复。

3. **智能备忘录、语音输入与后台提醒**
   - **本地离线解析 + AI 智能总结**：可将群通知、长文本或语音口述自动拆解为按时间先后排列的多阶段任务，自动换算相对日期并提取地点与待办子任务。
   - 支持 **语音输入**（Android 原生语音识别 / 浏览器语音接口）与多服务商 AI 配置（内置 DeepSeek、通义千问、OpenAI、Google Gemini、硅基流动预设，同时支持任意自定义模型名与 OpenAI 兼容接口）。
   - 支持 **列表视图** 与 **四象限矩阵视图**、动态紧迫度/截止时间/重要度/创建顺序等多种排序偏好（今日专注与备忘录分别记忆）、子任务勾选与已完成一键清空（带二次确认）。
   - 支持课前自定义分钟提醒、每日日程简报、15 分钟 / 60 分钟稍后延后；桌面端支持开机自启（含后台静默驻留托盘），Android 端支持原生后台精准提醒排程、通知通道与电池优化快捷检查。

4. **成就交互与跨端数据互通**
   - 14 周学习热力图、连续推进天数、成就徽章系统、自然物理彩纸特效与 **月光琴键**（支持《春日影》演奏，桌面端额外提供可自定义键位的全曲键盘钢琴练习模式）。
   - 支持浅色 / 深色 / 跟随系统主题、全局字号缩放、自定义字色与导入本地字体。
   - 支持全量 JSON 备份导出与一键覆盖恢复，电脑端与手机端可无损互传备份数据。
   - 支持 **双端自动/手动检查更新与多镜像应用内下载**：通过无 API 限流静态 `version.json` 多源检测，自动切换国内加速镜像并执行包体魔数与 SHA-256 完整性校验，校验通过后直接拉起系统安装。

---

## 技术栈

- **前端核心**：React 18、TypeScript 5、Vite 6、Tailwind CSS 3、Lucide React、PDF.js
- **桌面端**：Electron 33 + electron-builder（NSIS）+ Windows WinRT OCR
- **移动端**：Capacitor 6 + Android SDK + Google ML Kit 中文 OCR + 原生 `AlarmManager` 后台提醒
- **测试框架**：Vitest 2 + jsdom

---

## 本地开发与构建

```bash
# 安装依赖
npm install

# TypeScript 类型检查
npm run typecheck

# 运行单元测试（Vitest）
npm run test

# 构建前端静态资源
npm run build

# 启动桌面端（Electron 开发模式）
npm run electron:dev

# 打包 Windows 安装程序与安装目录
npm run electron:dist

# 同步前端资源到 Android 工程
npm run cap:sync
```
