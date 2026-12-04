# 系统架构

```mermaid
flowchart LR
  U[行业研究人员] --> W[React 研究工作台]
  W --> API[Express API / SSE]
  API --> DEVICE[General Medical Device Pi AgentSession]
  API --> DRUG[General Drug Pi AgentSession]
  DEVICE --> DD[(独立器械资料与会话)]
  DRUG --> PD[(独立药物资料与会话)]
  API --> DB[(SQLite)]
  API --> SNAP[HTML / PDF / JSON snapshots]
  API --> EXPORT[Word / Markdown / PDF / HTML / ZIP]
```

## 隔离原则

- 内部 Agent ID 保持 `ct` 和 `depression-drug`，仅用于兼容既有数据库；提示词、技能和界面均为通用医疗器械与通用药物研究。
- 两类 Agent 的完整系统提示词可分别编辑、持久化和恢复默认，保存后只影响新会话。项目级 `docx` 技能同时注册到 Kimi Code 与 Pi 资源加载器。
- Pi 会话只暴露 `read`、`grep`、`find`、`ls`，工作目录限定为相应 Agent 数据目录；不开放 Shell 或通用写入工具。
- 服务端负责公开 HTTPS URL 校验、DNS 私网检查、重定向校验、文件大小限制、快照写入和导出，模型不直接执行网络或文件写入。
- 报告审计检查资料、指标与来源的 `agentId`，阻止跨工作区引用。

## 执行流

1. 用户提交具体垂类、研究问题和一个或多个目标地区。
2. Pi 规划 Agent 根据问题和地区生成阶段计划，不预设 CT、抑郁症或固定完整目录；政策、技术、市场、投资为四项必备内容，计划同时返回默认或用户指定的目标篇幅。
3. 服务端不再执行 RAG、FTS、切片或相关性评分。每个任务按地区生成独立的原始资料目录和全文文件，保留 source/evidence ID、定位和快照路径。
4. Pi 自主使用 `grep`、`find`、`read` 决定关键词并检索本地原文；两个 Agent 的数据始终隔离。没有可用本地资料且关闭联网时任务失败，不进行空壳写作。
5. 开启网络搜索时，Pi 按原文覆盖情况自主调用 `web_search` 和 `web_fetch` 多轮搜索、阅读与补查。每次成功抓取都生成独立 source/evidence ID 并返回给模型引用；本地原文与联网资料由模型去重综合，搜索摘要本身不作为正式证据。
6. 用户确认后创建另一个 Pi AgentSession，只注入本地与网络入选片段；SSE 转发阶段、工具与文本增量事件。左侧栏单独列出运行中 Session，并在任务运行期间每 3 秒刷新 overview，完成后同步研究档案。删除运行任务时调用 `AgentSession.abort()`，等待运行清理结束后才删除任务与事件。LLM 综合、比较和趋势判断标为 interpretation，事实与数字仍须引用资料。
7. 报告模型返回 `ReportContent.document` 和入选资料 ID。动态文档由 Agent 自主排序的 heading、paragraph、list、table、callout、media 块组成，表格单元格独立引用；旧版摘要/章节报告保持兼容。基础完整性只要求 JSON 可解析且任务存在有效输出；初稿引用审计不再阻止保存，未知引用保留原文。导出仅拦截空报告，领域误选和资料缺口占主导保留为审计提示。
8. 两类 Agent 共享专业医疗投研 Skill。研究阶段先形成并保存冻结底稿，包含统一口径、关键发现、证据清单和冲突；底稿冻结后，成稿与质量检查不得新增联网资料或超出底稿的事实。初稿由 Pi 检查实质内容与引用，必要时在同一 session 做一次定向返修；引用审计不再阻止保存，未知引用保留原文。随后只执行一次 `humanizer-zh`，程序校验块 ID、类型、顺序、表格行列、缺口数量和全部引用；失败时保留上一版并标为待复核。成稿质量检查默认关闭，仅在用户明确开启时复核四项必备内容、引用、过度防御表达和目标篇幅，允许 Agent 调整结构并定向修复。
9. 服务端执行引用、数字元数据、地区归属、Agent 隔离和监管术语检查。新资料未经人工确认时，报告保持 `needs_review`。Word 导出由服务端使用 `docx` 直接转换同一报告数据，不让模型重新写正文，并从当前 Agent 系统提示词读取版式参数。
10. 自动检查不等于医学、法律或投资内容的人工审校；发布前仍需人工核对原文。

## 技术选型

- Node.js 22、TypeScript、Pi Coding Agent SDK 1.7.0；配置 DeepSeek 时优先使用 `deepseek-v4-pro` 或可选 `deepseek-flash`，否则使用本机 Kimi Coding Plan `kimi-coding/k3.1-pro`，再以 OpenRouter 备用模型兜底，支持 `RESEARCH_MODEL=provider/model` 覆盖
- Express 5、SSE、SQLite（Node 内置驱动）、Pi 文件检索工具
- React 19、Vite、Three.js、SVG/CSS
- Cheerio、PDF.js、Archiver、docx、系统 Chrome/Chromium
- 前端采用用户指定的 Hallmark Cobalt 主题 token、切角键帽控件与真实资料驱动的字符流

本地 MVP 不引入向量数据库、微服务、云账户或任务调度平台。SQLite 与文件目录可以在后续迁移到 PostgreSQL 和对象存储。
