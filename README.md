# 小祥工作表（CampusFlow）V2.1

面向大学生的跨平台 **课程表、考试安排与智能优先备忘录** 应用，基于 React + TypeScript + Tailwind CSS 构建核心界面，桌面端运行于 **Electron**（Windows），移动端运行于 **Capacitor + Android 原生能力**，双端共用业务逻辑与本地数据结构。

## 下载与安装（Releases）

前往 GitHub 发布页获取打包好的客户端与完整项目归档：

- **发布页地址**：https://github.com/doralt233/xiaoxiang-worktable/releases
- 包含文件：
  1. **Windows 电脑端安装包**：`XiaoxiangWorktable-Setup-V2.1.exe`（即 `小祥工作表-Setup-V2.1.exe`，NSIS 安装程序）
  2. **Android 手机端安装包**：`XiaoxiangWorktable-V2.1.apk`（即 `小祥工作表-V2.1.apk`）
  3. **全部项目文件压缩包**：`XiaoxiangWorktable-V2.1-AllFiles.zip`（完整源码、配置文件、桌面与 Android 工程目录）

> 说明：Windows 安装包已内置最新 Android APK，可直接安装使用；所有业务数据均保存在本地设备，不上传到任何第三方后端（仅在用户主动启用 AI 功能时请求其自行配置的 API 服务）。

---

## 核心功能亮点（V2.1）

1. **多校教务系统导入与课程识别**
   - 内置教务浏览器窗口（桌面端 Electron `WebContentsView` + 移动端 Android `WebView`），支持登录态保持、Cookie 导入导出、网页原貌/亮色显示以及静态 HTML 导出。
   - 多策略本地课表解析引擎：支持强智、正方、URP、树维及通用二维课表与列表课表，自动识别单双周、跳周、同格并排多门课程及合并单元格。
   - 支持 **PDF、课表长图（离线 WinRT / Android ML Kit OCR）及 `.ics` 日历** 双向导入导出。
   - 内置 **AI 课表/考试识别**：支持文本、网页结构与截图多模态识别；当选用纯文本模型（如 `deepseek-flash`）时自动先执行本地 OCR 再交由 AI 结构化整理。

2. **自由课表与考试日程管理**
   - 支持多课表档案创建、复制、切换与清空。
   - 支持自定义课表节数（不限于 12 节）以及 **早读 / 午读 / 晚读 / 晚自习** 等自定义命名时段，支持同时间段并行展示与自由调整位置；移动端展示起止时间范围。
   - 支持单周临时调课 / 停课、节假日调休换课、夏令时 / 冬令时作息切换。
   - 支持考试安排管理与自动识别（教务网页、文本、表格、PDF、截图），含考场、座位号、考前倒计时与复习待办生成。

3. **智能备忘录、语音输入与动态优先级排序**
   - **本地离线识别 + AI 智能总结**：可将长通知、群公告或口述需求自动拆解为多个按时间先后排列的任务节点，自动换算相对日期并提取地点与子任务清单。
   - 支持 **语音输入**（Android 原生语音识别与 Web Speech API）与多模型配置（内置 DeepSeek、Qwen、OpenAI、Gemini、SiliconFlow 预设并支持任意自定义模型与兼容接口）。
   - 支持 **重要性 × DDL 动态紧迫度排序** 与自定义排序（今日专注与备忘页各自记忆排序偏好）、艾森豪威尔四象限视图、已完成一键清空（带二次确认）。
   - 支持多节点提前提醒、准点系统通知（Android 精准闹钟通道 + Electron 托盘驻留）与 15 分钟稍后延后提醒。

4. **交互体验与跨端数据同步**
   - 学习进度热力图、连胜与成就徽章系统、自然物理彩纸特效、月光琴键（含《春日影》演奏与桌面端全曲键盘钢琴练习）。
   - 支持自定义字号、字色、导入本地字体、浅色 / 深色 / 跟随系统主题。
   - 全量 JSON 备份导出与一键覆盖恢复，实现电脑端与手机端数据无损同步。

---

## 技术栈

- **前端核心**：React 18、TypeScript 5、Vite 6、Tailwind CSS 3、Lucide React、PDF.js
- **桌面端**：Electron 33 + electron-builder（NSIS）+ Windows WinRT OCR
- **移动端**：Capacitor 6 + Android SDK + Google ML Kit 中文 OCR + 原生 `AlarmManager` 定时提醒
- **测试框架**：Vitest 2 + jsdom

---

## 本地开发与构建

### 1. 安装依赖

```bash
npm install
```

### 2. 开发调试与代码检查

```bash
# TypeScript 类型检查
npm run typecheck

# 运行单元测试（Vitest）
npm run test

# 构建前端静态资源
npm run build

# 启动桌面端（Electron 开发模式）
npm run electron:dev
```

### 3. 构建发布包

```bash
# 打包 Windows NSIS 安装包
npm run electron:dist

# 同步前端资源到 Android 工程，随后可用 Android Studio 或 Gradle 编译 APK
npm run cap:sync
```
