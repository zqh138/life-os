# Life OS 本地启动

Finder 双击根目录的 `启动人生系统.command`，或在项目终端执行 `npm run start`。

- 正式本地入口：`http://localhost:5173/`。人生大树从左侧「人生大树」进入；闪卡馆可直接访问 `http://localhost:5173/#flashcards`。旧的 `5174/life-tree` 不是此启动器的入口。
- 前端固定监听 `127.0.0.1:5173`，后端为 `127.0.0.1:8787`。已有本项目服务会复用，缺少哪个就启动哪个；未知端口占用会明确报错，不自动换端口、不关闭其他进程。
- 启动检查最多30秒。成功后服务持续运行，没有一小时预览到期；保持运行终端打开，Ctrl+C或退出终端只停止本次启动的服务，复用的原服务不受影响。
- 重启电脑后重新双击启动文件。本项目未配置系统开机自启，也未发布到公网。
- SQLite主库在 `data/life-os.db`；闪卡还依赖 `LIFE_OS_CARD_ROOT` 对应的本机素材库。修复启动流程不会清空用户数据。
- 启动器回归测试：`node --test scripts/dev-services.test.mjs`。

## 本机备份与决策闭环

- 「设置 → 本机数据备份」可立即备份、查看副本及预览恢复。启动服务及运行期间每小时检查，保留最近 **7 份日备份 + 4 份周备份**；服务关闭时不会自动执行。
- 副本在 `data/backups/`，使用 Node 官方 SQLite 在线备份接口并校验完整性。手动副本和恢复前安全副本不自动清理；升级后同日不兼容的自动副本保存在 `data/backups/legacy/`，不会覆盖旧副本。
- 恢复须先预览记录数量、勾选覆盖确认，再执行。预览有效 10 分钟，期间数据库或副本变化须重新预览；正在执行对话/写入、损坏或不同结构的副本会被拒绝。恢复前自动保存当前数据，再以单次事务恢复。
- 备份包括 SQLite 中的大树、对话、人格与附件索引，**不包含外部附件/闪卡素材文件、浏览器 AI 配置与 API Key**。同一硬盘备份不能抵御硬盘损坏。本轮未新增云备份或外盘备份。
- 决策台默认只参考正式原则；实验中原则须明确勾选本次参考，草稿/归档不参与。AI 新建议先收为草稿，关键信息不足先追问，用户仍可自行决定。
- 新决策冻结当时所选原则及补充事实，后续修改/删除原则不改历史依据。旧决策不伪造快照。决策实验复盘分别记录实际结果、过程质量、外部因素/运气。
- 人格快照引用真实记录编号和逐字原文；来源内容或自述变更会提示重新分析。人格建议进入决策台后保留实验期限，确认保存才落库；行为倾向不是官方人格测评。
- 对话批准不代表写入成功，只有工具实际成功才显示已落库；「开始新对话」切换服务端上下文，不删除历史数据库记录。行动推荐排除未完成前置任务及非进行中项目。

验证：

```sh
node --test scripts/dev-services.test.mjs scripts/backup-store.test.mjs scripts/decision-db.test.mjs scripts/decision-policy.test.mjs scripts/mbti-evidence.test.mjs scripts/decision-api.test.mjs
npm run build
```

隔离页面验收：构建后运行 `node scripts/qa-decision-ui.mjs`，访问它输出的随机端口。该脚本使用临时数据库和本机模拟模型，10 分钟自动停止并清理，不连接或改写主库；模型地址同样由脚本输出，不代表真实 AI 质量。

## 完整项目计划（2026-10-06）

从「行动池 → 项目卡 → 进入完整计划」打开独立页。现有“英语四级”项目入口是 `http://localhost:5173/#project/4`，不是另外一个临时端口。

1. 填真实目标、基础、自定目标日、可投入日及每日分钟数。每天维护系统的10分钟不等于学习预算。
2. 点「AI生成可编辑计划」或手动建草稿，检查步骤、完成标准、相对贡献评分、前置任务和资源入口。
3. 修改后点击「检查排程 / 保存草稿」。超载/依赖冲突不能启用；勾选确认后才创建或更新规范行动。
4. 在总览、计划表、阶段路线、任务关系、日历之间切换。日期色块、图谱节点和任务行共用选中详情；手机可跳转详情并返回。
5. 记录实际用时、结果及可选正确率；可记录一次进展而不完成任务。调整计划会引用结果，保留已完成、进行中、手动修改的任务，并先展示调整影响。

- 规范任务仍在现有 `actions`；计划及资源、分钟排程、结果、版本保存在新增SQLite表中。行动池、人生大树和复盘读取同一批行动，不重复建一套任务。
- 资源只选搜索池中的真实HTTPS链接，或用户手动核验的链接。HEAD检查只表示网址响应；不能证明课程相关性、免费观看、无需登录或题目质量。403/超时会显示未通过，不假装成功。
- AI与搜索只在用户点击时触发；页面说明发送范围。API Key沿用浏览器配置，主库没有新增Key记录。本轮没有使用真实Key验证模型输出。
- 切换任务保留本次页面内未提交的用时/结果/资源填写；刷新或离开页面不承诺永久保留未提交表单。草稿需检查保存，结果需点击保存。
- 新版备份包含全部计划表；升级前旧备份因结构不同会被现有恢复安全检查拒绝，不能直接恢复到新版。保留旧副本，勿把此限制当成备份损坏或强行覆盖。

验证：`node --experimental-strip-types --test scripts/project-plan.test.mjs scripts/decision-db.test.mjs scripts/decision-policy.test.mjs scripts/decision-api.test.mjs scripts/backup-store.test.mjs`（17项通过），`npm run build`（通过）。

隔离页面验收：`node scripts/project-plan-fixture.mjs` 创建临时数据库和本机模拟模型，15分钟自动停止；默认端口18773/18787/19191，仅用于验收，不是长期使用入口。截图和证据在 `output/project-plan-concepts-2026-10-05/implementation-evidence.md`。保留既有工作台导航与真实数据适配；效果图机械对比未过72%门，不宣称逐像素复刻。

## 经历记录与 AI 分析（2026-10-10）

入口：左侧「经历记录」，或 `http://localhost:5173/#experiences`。第三套双栏工作区：原素材与可回跳引用的推测并排，手机切换查看。

1. 设置上方文字 AI；在「经历素材识别」单独填写支持图片的模型与 `/audio/transcriptions` 转录接口。只有确认文字模型支持图片时才复用，不能默认把 DeepSeek 文字配置当作看图/转写配置。
2. 新建经历，填写标题/日期、描述或附件，选择参考范围；默认上传完成后分析一次，也可以只保存。原件留在本机，所选素材和原文会发送给配置的服务商；联网关闭不等于 AI 离线。
3. 核对 PDF 页码/音频片段，纠正识别内容；修改会让旧报告待更新，不自动重分析。MD 导出对应所选报告。
4. 经历页「备份」下载独立 ZIP，包含原件、预览、来源及保留的分析版本；导入须预览后合并，保留当前冲突、跳过本机已删除记录，不自动调用 AI。设置中的旧 SQLite 快照不能替代原素材 ZIP。

限额：单批 5 文件/50MB、单文件20MB、PDF50页、录音10分钟、报告最近20版本；ZIP200MB（原件合计190MB）/2000经历。原始与最新纠正内容保留，但不是无限编辑历史。超限明确拒绝，不静默丢资料。

验证：`node --test --test-timeout=180000 scripts/experiences.test.mjs scripts/backup-store.test.mjs`（19项通过），`npm run build`。`node scripts/experience-qa.mjs` 为15分钟自动停止的隔离验收环境，不是日常启动。真实供应商 OCR/中文转写/推理质量尚未付费实测，详见 `docs/经历记录-交付验收.md`。

## 原模板技术说明

# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
