# Policy & Tech Research Agents

面向行业研究人员的本地双 Agent 工作台：

- **General Medical Device Research Agent**：输入任意医疗器械垂类，调研行业、监管、技术与产品。
- **General Drug Research Agent**：输入任意药物、适应症或治疗领域，调研行业、监管、机制与临床管线。

两个 Agent 使用独立 Pi 会话、提示词、工作目录、SQLite 资料和报告。内部沿用 `ct` 与 `depression-drug` 作为数据隔离 ID，以兼容既有数据，不再限制研究主题。

## 启动

要求 Node.js >= 22.19。PDF 导出需要 Chrome 或 Chromium。

```bash
cd /Users/yunxiang/aunsure/build_agent
cp .env.example .env                 # 可选
npm install
npm run seed                         # 首次抓取并确认示范来源
npm run dev                          # Web: 5173 / API: 8787
```

生产模式：

```bash
npm run build
npm start                            # http://127.0.0.1:8787
```

配置 DeepSeek 密钥后，系统优先使用设置页选择的 DeepSeek 模型生成研究计划和报告，默认 `deepseek-v4-pro`，可切换为更经济的 `deepseek-flash`。未配置 DeepSeek 时，优先使用本机 Pi 已授权的 Kimi Coding Plan `kimi-coding/k3.1-pro`；这里使用的是本机订阅授权，不是离线模型。该授权不可用时才使用前端“API 与模型”中录入的 OpenRouter 计费密钥，默认备用研究模型为 `openai/gpt-5.4-mini`，可在界面中更换。也支持 `RESEARCH_MODEL=provider/model` 显式覆盖。模型请求失败会返回明确错误，不生成虚假的计划或报告。不要将 API 绑定到公网，本版本是单用户本地工作台。

## API Key 与计费

在顶栏或侧栏打开“API 与模型”，分别粘贴 DeepSeek 或 OpenRouter API Key。服务端先向对应官方接口校验，再保存到 macOS 钥匙串；其他系统使用权限为 `600` 的本地文件。密钥不会进入浏览器本地存储、SQLite、报告、日志或 Git。设置接口只返回脱敏尾号，留空密钥字段即可仅修改模型。macOS 自动使用系统 VPN 代理，也可通过 `HTTPS_PROXY` 显式配置，`RESEARCH_USE_SYSTEM_PROXY=0` 可关闭自动代理。

同一设置页可分别编辑药物与医疗器械 Agent 的完整系统提示词，并单独恢复默认。提示词保存在本机 `data/workbench-settings.json`，只影响新研究。默认提示词包含直接务实的表达原则、政策/技术/市场/投资四项必备内容，以及 Word 报告的页面、字体、字号、行距和段距规范。

## 使用流程

1. 选择医疗器械或药物工作区，输入具体垂类和研究问题。
2. 选择中国、美国、欧洲中的一个或多个地区。
3. Agent 先生成针对问题的阶段性计划。政策、技术、市场、投资为四项必备内容，其余目录和结构由 Agent 自主决定；计划页展示目标篇幅，默认正文约 6000～8000 字，优先保证证据和论证深度；用户也可直接在 Prompt 中写明字数或深度，用户指定始终优先。
4. 系统不再执行 RAG、FTS、切片评分或固定数量预选。确认计划后，每个任务生成独立的原始资料目录和全文文件，由 Pi 自主使用 `grep`、`find`、`read` 选择关键词、检索并阅读本地原文。开启网络搜索时，由 Pi 按需调用 `web_search` 与 `web_fetch` 多轮补查，网页转为可审计资料。
5. 本地原文与联网资料由同一个 AgentSession 自主阅读、去重和综合。Agent 根据问题选择报告形式，并自由组合标题、段落、列表、表格、提示框与媒体，不强制摘要或固定章节；资料缺口仅保留在内部 `gaps` 字段用于审计，不进入研究目录，也不作为网页或导出报告章节；没有可用资料且未开启联网时任务明确失败。成稿只保留 JSON 可解析和任务存在有效输出等基础完整性要求；初稿引用审计发现未知引用时保留原文，不再阻止保存。导出仅拦截空报告，领域不匹配或资料缺口占主导只作为审计提示。两类 Agent 共享 `packages/agents/medical-investment/SKILL.md`，按专业医疗投研而非知识问答定位执行。系统先让 Agent 自主研究并生成冻结底稿，持久化到 `research-notes/<taskId>.md`；成稿和质量检查只能使用底稿中的事实、数字与引用，冻结后禁止新增联网资料。初稿由 Pi 做覆盖与引用检查并允许一次定向返修，再执行一次 `humanizer-zh` 中文自然润色。默认关闭的“成稿质量检查”可在 Prompt 窗口明确开启，用于复核四项必备内容、引用、表达与篇幅并定向修复；未开启时跳过这一步，基础结构和导出审计不受影响。
6. 通过“添加资料”增加 HTTPS 网页或本地 PDF，也可导入 HTML、CSV、JSON、TXT。PDF 自动抽取最多 80 页文本并保留页码标记，本地文件不要求原文地址。
7. 新导入文本可立即参与检索，但仍保留待确认状态；人工确认前，引用它的报告标为待复核。扫描件需要先转换为可检索文本。
8. 在报告、地区对比、资料库和任务记录之间切换。左侧栏单独显示当前工作区执行中的 Session，点击可进入任务记录；运行期间每 3 秒刷新状态，完成后更新研究档案。执行中 Session 和任务记录均可删除：系统先调用 Pi `AgentSession.abort()`，等待运行清理完成，再删除任务与事件；已生成报告保留。视图、工作区和地区筛选保存在 URL 中。
9. 导出 Word、Markdown、PDF、打印 HTML 或资料 ZIP。Word 是可编辑的原生 `.docx`，与网页使用同一份报告内容，保留标题、列表、表格、历史图片、页码、编号注释和可点击来源；文末按首次引用顺序统一列出实际来源与原文定位。

## 常用命令

```bash
npm run build
npm test
npm run test:browser                 # 需先启动 8787，并保证 Pi 模型可访问
npm run seed                         # 只补抓不存在的或未确认来源
```

## 已知边界

- 网页可以来自任意公开 HTTPS 域名；系统校验重定向并阻止本机、私有网络和凭据 URL，不绕过验证码或访问控制。
- 自动引用检查不能代替语义审校。临床登记状态不等于疗效，监管许可不等于实际销售或投资收益。
- 第一版不包含商业市场数据库、全量历史爬取、定时推送、多用户权限或云同步。
- Node 22 的 `node:sqlite` 会输出 ExperimentalWarning；当前已验证 SQLite 可用；全文检索由 Agent 使用文件工具自主完成。
- Word 生成使用项目级官方 `anthropics/skills@docx` 技能与 `docx` npm 包；技能同时暴露给 Kimi Code 和 Pi Agent。历史报告图片按通用媒体保留，不再提供自动生成图片功能。

详见 `docs/architecture.md`、`docs/evidence-schema.md`、`docs/sources.md` 和 `docs/verification.md`。
