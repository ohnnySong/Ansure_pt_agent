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

系统优先使用本机 Pi 已授权的 Kimi Coding Plan `kimi-coding/k3.1-pro` 生成研究计划和报告；这里使用的是本机订阅授权，不是离线模型。该授权不可用时才使用前端“API 与模型”中录入的 OpenRouter 计费密钥，默认备用研究模型为 `openai/gpt-5.4-mini`，可在界面中更换。也支持 `RESEARCH_MODEL=provider/model` 显式覆盖。模型请求失败会返回明确错误，不生成虚假的计划或报告。不要将 API 绑定到公网，本版本是单用户本地工作台。

## API Key 与计费

在顶栏或侧栏打开“API 与模型”，粘贴 OpenRouter API Key。服务端先向 OpenRouter 校验，再保存到 macOS 钥匙串；其他系统使用权限为 `600` 的本地文件。密钥不会进入浏览器本地存储、SQLite、报告、日志或 Git。设置接口只返回脱敏尾号，留空密钥字段即可仅修改模型。macOS 自动使用系统 VPN 代理，也可通过 `HTTPS_PROXY` 显式配置，`RESEARCH_USE_SYSTEM_PROXY=0` 可关闭自动代理。

## 使用流程

1. 选择医疗器械或药物工作区，输入具体垂类和研究问题。
2. 选择中国、美国、欧洲中的一个或多个地区。
3. Agent 先生成针对问题的阶段性计划，不使用固定目录。
4. 系统根据问题与阶段计划执行 RAG，通过 SQLite FTS5、中文二元词、英文术语和片段相关性排序，只保留所选地区的资料。开启网络搜索时，确认计划后由 Pi 按需调用 `web_search` 与 `web_fetch` 多轮补查，网页转为可审计资料并再次进行原始问题锚定过滤。
5. 本地 RAG 与网络二次召回结果去重后进入独立 AgentSession，由 LLM 综合推理。Agent 根据问题选择报告形式，并自由组合标题、段落、列表、表格、提示框与媒体，不强制摘要或固定章节；没有命中时任务明确失败且不创建可导出报告。最终目录逐项映射到非缺口正文，空壳或领域不匹配报告禁止导出。初稿先由 Pi 做覆盖与引用检查并允许一次定向返修，最后只执行一次 `humanizer-zh` 中文自然润色，再进入引用审计。
6. 通过“添加资料”增加 HTTPS 网页或本地 PDF，也可导入 HTML、CSV、JSON、TXT。PDF 自动抽取最多 80 页文本并保留页码标记，本地文件不要求原文地址。
7. 新导入文本可立即参与检索，但仍保留待确认状态；人工确认前，引用它的报告标为待复核。扫描件需要先转换为可检索文本。
8. 在报告、地区对比、资料库和任务记录之间切换。视图、工作区和地区筛选保存在 URL 中。
9. 导出 Markdown、PDF、打印 HTML 或资料 ZIP。正文使用编号注释，文末按首次引用顺序统一列出实际来源与原文定位。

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
- Node 22 的 `node:sqlite` 会输出 ExperimentalWarning；当前已验证 SQLite 与 FTS5 可用。
- `apps/server/src/media.ts` 通过 OpenRouter Chat Completions 调用 Nano Banana，解析 `message.images` 并保存本地图片；支持 macOS Keychain 凭据。上游区域或条款限制会明确报错，不会伪造图片。

详见 `docs/architecture.md`、`docs/evidence-schema.md`、`docs/sources.md` 和 `docs/verification.md`。
