# 系统架构

```mermaid
flowchart LR
  U[行业研究人员] --> W[React 研究工作台]
  W --> API[Express API / SSE]
  API --> DEVICE[General Medical Device Pi AgentSession]
  API --> DRUG[General Drug Pi AgentSession]
  DEVICE --> DD[(独立器械资料与会话)]
  DRUG --> PD[(独立药物资料与会话)]
  API --> DB[(SQLite + FTS5)]
  API --> SNAP[HTML / PDF / JSON snapshots]
  API --> EXPORT[Markdown / PDF / ZIP]
```

## 隔离原则

- 内部 Agent ID 保持 `ct` 和 `depression-drug`，仅用于兼容既有数据库；提示词、技能和界面均为通用医疗器械与通用药物研究。
- Pi 会话只暴露 `read`、`grep`、`find`、`ls`，工作目录限定为相应 Agent 数据目录；不开放 Shell 或通用写入工具。
- 服务端负责公开 HTTPS URL 校验、DNS 私网检查、重定向校验、文件大小限制、快照写入和导出，模型不直接执行网络或文件写入。
- 报告审计检查资料、指标与来源的 `agentId`，阻止跨工作区引用。

## 执行流

1. 用户提交具体垂类、研究问题和一个或多个目标地区。
2. Pi 规划 Agent 仅根据问题和地区生成非模板化阶段计划，不预设 CT、抑郁症或固定目录。
3. 服务端把问题、目标和步骤组成检索输入，对本地资料全文切片，通过 SQLite FTS5、中文二元词、英文术语与片段相关性排序。
4. RAG 仅保留目标地区和 `GLOBAL` 资料；两个 Agent 的数据始终隔离。已成功提取文本的新资料可参与召回，无命中不阻塞计划确认。
5. 开启网络搜索时，Pi 按资料覆盖情况自主调用 `web_search` 和 `web_fetch` 多轮搜索、阅读与补查。每次成功抓取都生成独立 source/evidence ID 并返回给模型引用；本地 RAG 与联网资料去重合并，搜索摘要本身不作为正式证据。
6. 用户确认后创建另一个 Pi AgentSession，只注入本地与网络入选片段；SSE 转发阶段、工具与文本增量事件。LLM 综合、比较和趋势判断标为 interpretation，事实与数字仍须引用资料。
7. 报告模型返回 `ReportContent.document` 和入选资料 ID。动态文档由 Agent 自主排序的 heading、paragraph、list、table、callout、media 块组成，表格单元格独立引用；旧版摘要/章节报告保持兼容。无资料时任务失败且不创建可导出报告；计划目录逐项映射到非缺口内容块，领域误选和空壳报告会被拦截。
8. 初稿由 Pi 检查实质内容与引用，必要时在同一 session 做一次定向返修。最终只执行一次 `humanizer-zh`，程序校验块 ID、类型、顺序、表格行列、缺口数量和全部引用；失败时保留上一版并标为待复核。
9. 服务端执行引用、数字元数据、地区归属、Agent 隔离和监管术语检查。新资料未经人工确认时，报告保持 `needs_review`。
10. 自动检查不等于医学、法律或投资内容的人工审校；发布前仍需人工核对原文。

## 技术选型

- Node.js 22、TypeScript、Pi Coding Agent SDK 1.7.0；优先使用本机 Kimi Coding Plan `kimi-coding/k3.1-pro`，本机授权不可用时使用前端录入的 OpenRouter 计费密钥与备用模型，支持 `RESEARCH_MODEL=provider/model` 覆盖
- Express 5、SSE、SQLite（Node 内置驱动）、FTS5
- React 19、Vite、Three.js、SVG/CSS
- Cheerio、PDF.js、Archiver、系统 Chrome/Chromium
- 前端采用用户指定的 Hallmark Cobalt 主题 token、切角键帽控件与真实资料驱动的字符流

本地 MVP 不引入向量数据库、微服务、云账户或任务调度平台。SQLite 与文件目录可以在后续迁移到 PostgreSQL 和对象存储。
