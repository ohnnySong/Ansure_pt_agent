import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowRight, BookOpen, Box, Check, CheckCircle2, ChevronDown, CircleAlert, Clock3, Database, ExternalLink, FileArchive, FileText, FlaskConical, Globe2, KeyRound, Layers3, Link2, LoaderCircle, Menu, PanelRightClose, Plus, RefreshCw, Send, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { AGENTS, MARKETS, isAgentId, reportTextBlocks, type AgentId, type Evidence, type Market, type Report, type ResearchTask, type Source, type TaskEvent } from '@research/shared';
import { CobaltField } from './CobaltField.js';
import { ReportBody } from './ReportBody.js';

type DeleteTarget = { kind: 'report' | 'task'; id: string; title: string };
type Overview = { id: AgentId; reports: Array<Pick<Report, 'id' | 'title' | 'status' | 'asOf' | 'version' | 'updatedAt'>>; tasks: ResearchTask[]; sources: Source[]; allowedHosts: string[] };
type Health = { piVersion: string; wordSkill: string };
type View = 'report' | 'policy' | 'evidence' | 'tasks';
type MarketFilter = 'ALL' | Market;

const api = async <T,>(url: string, options?: RequestInit): Promise<T> => {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `请求失败 (${response.status})`);
  return body as T;
};
const statusText: Record<string, string> = { complete: '已完成', needs_review: '待复核', draft: '草稿', planned: '待确认', running: '执行中', failed: '失败' };
const cleanText = (value: string) => value.replaceAll('证据', '资料');
const viewText: Record<View, string> = { report: '研究报告', policy: '地区对比', evidence: '资料库', tasks: '任务记录' };
const initialParams = new URLSearchParams(window.location.search);
const initialAgent = initialParams.get('agent');
const initialView = initialParams.get('view') as View;
const initialMarket = initialParams.get('market') as MarketFilter;

export default function App() {
  const [agentId, setAgentId] = useState<AgentId>(initialAgent && isAgentId(initialAgent) ? initialAgent : 'ct');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [reportId, setReportId] = useState<string>();
  const [evidence, setEvidence] = useState<Evidence>();
  const [health, setHealth] = useState<Health>();
  const [view, setView] = useState<View>(['report', 'policy', 'evidence', 'tasks'].includes(initialView) ? initialView : 'report');
  const [market, setMarket] = useState<MarketFilter>(['ALL', 'CN', 'US', 'EU'].includes(initialMarket) ? initialMarket : 'ALL');
  const [modal, setModal] = useState<'research' | 'source' | 'settings' | null>(null);
  const [rightOpen, setRightOpen] = useState(() => window.innerWidth > 1100);
  const [mobileNav, setMobileNav] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>();

  const showToast = (message: string) => { setToast(cleanText(message)); setTimeout(() => setToast(''), 4500); };
  const loadReport = useCallback(async (id: string) => {
    const data = await api<Report>(`/api/reports/${id}`);
    setReport(data);
    setReportId(id);
    const first = reportTextBlocks(data.content).flatMap(block => block.evidenceIds)[0];
    setEvidence(data.evidence?.find(item => item.id === first) || data.evidence?.[0]);
  }, []);
  const loadOverview = useCallback(async (id: AgentId, selectFirst = true) => {
    setLoadError('');
    try {
      const data = await api<Overview>(`/api/agents/${id}/overview`);
      setOverview(data);
      if (selectFirst && data.reports[0]) await loadReport(data.reports[0].id);
      else if (selectFirst) setReport(null);
    } catch (error) {
      setLoadError((error as Error).message);
      throw error;
    }
  }, [loadReport]);

  const runningCount = overview?.tasks.filter(task => task.status === 'running').length || 0;
  useEffect(() => {
    if (!runningCount) return;
    const timer = window.setInterval(() => { void loadOverview(agentId, false).catch(() => undefined); }, 3000);
    return () => window.clearInterval(timer);
  }, [agentId, runningCount, loadOverview]);
  useEffect(() => {
    setOverview(null);
    setReport(null);
    setReportId(undefined);
    setEvidence(undefined);
    setView('report');
    void loadOverview(agentId).catch(error => showToast(error.message));
  }, [agentId, loadOverview]);
  useEffect(() => { void api<Health>('/api/health').then(setHealth).catch(() => undefined); }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('agent', agentId);
    params.set('view', view);
    if (market === 'ALL') params.delete('market'); else params.set('market', market);
    window.history.replaceState(null, '', `${window.location.pathname}?${params}`);
  }, [agentId, view, market]);
  useEffect(() => { document.querySelector('.content-scroll')?.scrollTo({ top: 0 }); }, [reportId, view]);

  const refresh = async () => {
    if (!overview || !report) return;
    setBusy(true);
    try {
      const result = await api<{ report: Report; checks: unknown[] }>(`/api/reports/${report.id}/refresh`, { method: 'POST' });
      await loadOverview(agentId, false);
      await loadReport(result.report.id);
      showToast(`更新检查完成，已保存 v${result.report.version}，等待复核。`);
    } catch (error) { showToast((error as Error).message); }
    finally { setBusy(false); }
  };
  const removeTarget = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget, wasCurrent = target.kind === 'report' && reportId === target.id;
    const nextReport = overview?.reports.find(item => item.id !== target.id);
    setBusy(true);
    try {
      await api(target.kind === 'report' ? `/api/reports/${target.id}` : `/api/research/${target.id}`, { method: 'DELETE' });
      setDeleteTarget(undefined);
      await loadOverview(agentId, false);
      if (wasCurrent) {
        setReport(null); setReportId(undefined); setEvidence(undefined);
        if (nextReport) await loadReport(nextReport.id);
      }
      showToast(target.kind === 'report' ? '研究档案已删除，底层资料仍保留。' : '任务记录已删除，已生成报告仍保留。');
    } catch (error) { showToast((error as Error).message); }
    finally { setBusy(false); }
  };
  const filteredSources = useMemo(() => overview?.sources.filter(source => market === 'ALL' || source.market === market) || [], [overview, market]);
  const inspectorSources = useMemo(() => {
    const sources = view === 'report' && report ? report.sources || [] : overview?.sources || [];
    return sources.filter(source => market === 'ALL' || source.market === market);
  }, [overview, report, view, market]);
  const selectEvidence = (id: string) => { setEvidence(report?.evidence?.find(item => item.id === id)); setRightOpen(true); };
  const verifyCurrent = async (locator: string, excerpt: string) => {
    if (!evidence) return;
    setBusy(true);
    try {
      await api(`/api/sources/${evidence.sourceId}/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locator, excerpt }) });
      if (report) await loadReport(report.id);
      await loadOverview(agentId, false);
      showToast('已保存人工确认状态，既有报告版本保持不变。');
    } catch (error) { showToast((error as Error).message); }
    finally { setBusy(false); }
  };
  const runningTasks = overview?.tasks.filter(task => task.status === 'running') || [];
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">跳到研究内容</a>
    <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
      <div className="brand"><div className="brand-mark">P/T</div><div><b>Policy & Tech</b><small>本地研究工作台</small></div><button type="button" className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="关闭导航"><X size={20} /></button></div>
      <div className="nav-label">研究边界 <span>02</span></div>
      <div className="workspace-list">{(Object.keys(AGENTS) as AgentId[]).map(id => <button type="button" key={id} className={`workspace ${agentId === id ? 'active' : ''}`} onClick={() => { setAgentId(id); setMobileNav(false); }}>{id === 'ct' ? <Box size={20} /> : <FlaskConical size={20} />}<span><b>{AGENTS[id].shortName}</b><small>{id === 'ct' ? '任意器械垂类' : '任意药物领域'}</small></span><ArrowRight size={16} /></button>)}</div>
      {runningTasks.length > 0 && <><div className="nav-label session-label">执行中 Session <span>{runningTasks.length}</span></div><div className="session-nav">{runningTasks.map(task => <div className="session-nav-item" key={task.id}><button type="button" className="session-open" onClick={() => { setView('tasks'); setMobileNav(false); }} title={cleanText(task.question)}><LoaderCircle size={16} className="spin" /><span>{cleanText(task.question)}</span><small>{new Date(task.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</small></button><button type="button" className="icon-button session-delete" onClick={() => setDeleteTarget({ kind: 'task', id: task.id, title: task.question })} aria-label={`删除执行中 Session ${cleanText(task.question)}`} title="中止并删除 Session"><Trash2 size={14} /></button></div>)}</div></>}
      <div className="nav-label report-label">研究档案 <span>{overview?.reports.length || 0}</span></div>
      <div className="report-nav">{overview?.reports.map(item => <div className="report-nav-item" key={item.id}><button type="button" className={`report-open ${reportId === item.id ? 'active' : ''}`} onClick={() => { void loadReport(item.id); setView('report'); setMobileNav(false); }}><FileText size={16} /><span>{cleanText(item.title)}</span><small>v{item.version}</small></button><button type="button" className="icon-button report-delete" onClick={() => setDeleteTarget({ kind: 'report', id: item.id, title: item.title })} aria-label={`删除研究档案 ${cleanText(item.title)}`} title="删除研究档案"><Trash2 size={14} /></button></div>)}</div>
      <div className="sidebar-bottom"><div className="system-line"><Database size={16} /><div>本地研究节点<small>Pi {health?.piVersion || '…'} / SQLite</small></div></div><button type="button" className="button secondary source-add" onClick={() => setModal('settings')}><KeyRound size={16} />API 与模型</button><button type="button" className="button secondary source-add" onClick={() => setModal('source')}><Plus size={16} />添加资料</button></div>
    </aside>
    {mobileNav && <button type="button" className="nav-scrim" onClick={() => setMobileNav(false)} aria-label="关闭导航" />}

    <main className="main-shell" id="main-content">
      <header className="topbar"><button type="button" className="icon-button menu-button" onClick={() => setMobileNav(true)} aria-label="打开导航" aria-expanded={mobileNav}><Menu size={20} /></button><div className="crumb"><span>{AGENTS[agentId].shortName}</span><b>{viewText[view]}</b></div><div className="top-actions"><span className="local-state"><ShieldCheck size={16} />本地隔离</span><button type="button" className="button secondary settings-button" onClick={() => setModal('settings')}><KeyRound size={16} />API 设置</button><button type="button" className="button secondary new-source" onClick={() => setModal('source')}><Upload size={16} />导入资料</button><button type="button" className="button primary" onClick={() => setModal('research')}><Plus size={16} />新建研究</button></div></header>
      <div className="workspace-heading"><div className="workspace-copy"><h1>{AGENTS[agentId].name}</h1><p>{AGENTS[agentId].description}</p><button type="button" className="text-button heading-action" onClick={() => setModal('research')}>输入一个具体垂类<ArrowRight size={16} /></button></div><CobaltField sources={overview?.sources || []} tasks={overview?.tasks || []} /></div>
      <nav className="view-tabs" aria-label="工作区视图">{(['report', 'policy', 'evidence', 'tasks'] as View[]).map(id => { const Icon = id === 'report' ? BookOpen : id === 'policy' ? Globe2 : id === 'evidence' ? Database : Activity; return <button type="button" key={id} className={view === id ? 'active' : ''} onClick={() => setView(id)}><Icon size={16} />{viewText[id]}{id === 'tasks' && overview?.tasks.length ? <span>{overview.tasks.length}</span> : null}</button>; })}<div className="market-filter"><span>地区</span>{(['ALL', 'CN', 'US', 'EU'] as const).map(item => <button type="button" className={market === item ? 'active' : ''} key={item} onClick={() => setMarket(item)}>{item === 'ALL' ? '全部' : MARKETS[item]}</button>)}</div></nav>

      <div className={`content-layout ${rightOpen ? 'with-inspector' : ''}`}>
        <div className="content-scroll">
          {loadError && !overview ? <div className="empty-state"><CircleAlert size={28} /><h2>工作区载入失败</h2><p>{cleanText(loadError)}</p><button type="button" className="button primary" onClick={() => void loadOverview(agentId).catch(() => undefined)}>重新载入工作区</button></div> : !overview ? <Loading label="正在载入独立工作区" /> : view === 'tasks' ? <TasksView tasks={overview.tasks} onOpen={id => { void loadReport(id); setView('report'); }} onDelete={task => setDeleteTarget({ kind: 'task', id: task.id, title: task.question })} /> : view === 'policy' ? <PolicyView sources={filteredSources} onSelect={source => { const item = report?.evidence?.find(entry => entry.sourceId === source.id); if (item) { setEvidence(item); setRightOpen(true); } else showToast('这份资料尚未进入当前报告，可在新建研究时由 Agent 自主检索。'); }} /> : view === 'evidence' ? <SourcesView sources={filteredSources} report={report} onSource={source => { const item = report?.evidence?.find(entry => entry.sourceId === source.id); if (item) { setEvidence(item); setRightOpen(true); } else showToast('这份资料尚未进入当前报告，可在新建研究时由 Agent 自主检索。'); }} onAdd={() => setModal('source')} /> : !report ? <div className="empty-state"><BookOpen size={28} /><h2>还没有研究报告</h2><p>输入一个具体垂类，先生成计划，再由 Agent 自主检索本地原文。</p><button type="button" className="button primary" onClick={() => setModal('research')}>新建研究</button></div> : <>
            <article className="report">
              <div className="report-kicker"><span className={`status status-${report.status}`}>{report.status === 'complete' ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}{statusText[report.status]}</span></div>
              <h2>{cleanText(report.title)}</h2><p className="report-question">{cleanText(report.question)}</p>
              <div className="report-meta"><span><Clock3 size={14} />数据截止 {report.asOf}</span><span><Layers3 size={14} />版本 v{report.version}</span><span><Database size={14} />{report.sources?.length || 0} 份资料</span></div>
              <div className="report-actions"><button type="button" className="button secondary danger-action" disabled={busy} onClick={() => setDeleteTarget({ kind: 'report', id: report.id, title: report.title })}><Trash2 size={16} />删除档案</button><button type="button" className="button secondary" disabled={busy} onClick={() => void refresh()}><RefreshCw size={16} className={busy ? 'spin' : ''} />检查更新</button><div className="export-wrap"><button type="button" className="button secondary" onClick={() => setExportOpen(!exportOpen)} aria-expanded={exportOpen} disabled={report.audit?.some(finding => finding.code === 'empty-report')}><ArrowDownToLine size={16} />导出报告<ChevronDown size={16} /></button>{exportOpen && <div className="export-menu">{[['docx', 'Word 报告', FileText], ['md', 'Markdown', FileText], ['pdf', 'PDF 报告', FileText], ['evidence', '资料包 ZIP', FileArchive], ['html', '打印版 HTML', Globe2]].map(([format, label, Icon]: any) => <a key={format} href={`/api/reports/${report.id}/export/${format}`} onClick={() => setExportOpen(false)}><Icon size={16} />{label}</a>)}</div>}</div></div>
              {report.audit?.length ? <div className="audit-banner"><CircleAlert size={20} /><div><b>发布检查：{report.audit.length} 项待处理</b><span>{cleanText(report.audit[0].message)}</span></div></div> : <div className="audit-banner pass"><ShieldCheck size={20} /><div><b>引用完整性检查通过</b><span>关键数字和引用均已关联确认资料。</span></div></div>}
              <ReportBody report={report} selectedId={evidence?.id} onSelect={selectEvidence} />
              <footer className="report-footer"><ShieldCheck size={20} /><span>报告区分监管事实、解释性归纳与资料缺口。日期和数字可通过右侧引用回到原始出处。</span></footer>
            </article>
          </>}
        </div>
        {rightOpen && <aside className="inspector"><div className="inspector-head"><div><h2>资料详情</h2><span>{inspectorSources.length} 份当前范围资料</span></div><button type="button" className="icon-button" onClick={() => setRightOpen(false)} aria-label="关闭资料面板"><PanelRightClose size={20} /></button></div>{evidence ? <SourceDetail evidence={evidence} onVerify={verifyCurrent} busy={busy} /> : <div className="empty-evidence"><Link2 size={28} /><b>选择一条引用</b><p>查看原始出处、原文定位、抓取时间和内容哈希。</p></div>}<div className="inspector-sources"><div className="inspector-label">来源清单</div>{inspectorSources.map(source => <button type="button" key={source.id} onClick={() => { const item = report?.evidence?.find(entry => entry.sourceId === source.id); if (item) setEvidence(item); else setEvidence(undefined); }} className={evidence?.sourceId === source.id ? 'active' : ''}><div><b>{cleanText(source.title)}</b><small>{MARKETS[source.market]} / {source.institution}</small></div><ArrowRight size={16} /></button>)}</div></aside>}
      </div>
      {!rightOpen && <button type="button" className="button secondary reopen-inspector" onClick={() => setRightOpen(true)}><Link2 size={16} />资料面板</button>}
    </main>

    {modal === 'research' && overview && <ResearchModal agentId={agentId} overview={overview} onClose={() => setModal(null)} onDone={async id => { setModal(null); await loadOverview(agentId, false); await loadReport(id); setView('report'); }} />}
    {modal === 'source' && <SourceModal agentId={agentId} onClose={() => setModal(null)} onDone={async () => { setModal(null); await loadOverview(agentId, false); showToast('资料已保存原文与提取文本，Agent 可以在新建研究中自主检索。'); }} />}
    {modal === 'settings' && <SettingsModal onClose={() => setModal(null)} onDone={async removed => { setModal(null); setHealth(await api<Health>('/api/health')); showToast(removed === 'openrouter' ? 'OpenRouter 密钥已移除。' : removed === 'deepseek' ? 'DeepSeek 密钥已移除。' : 'API、模型与 Agent 提示词已保存。'); }} />}
    {deleteTarget && <Modal title={deleteTarget.kind === 'report' ? '删除研究档案' : '删除任务记录'} subtitle="此操作不可撤销" onClose={() => setDeleteTarget(undefined)}><div className="delete-confirm"><p>{deleteTarget.kind === 'report' ? '将删除报告、版本关联及对应导出文件，底层资料会保留。' : '若任务正在执行，将先中止 Agent 并清理运行现场，再删除任务与执行事件；已生成报告会保留。'}</p><strong>{cleanText(deleteTarget.title)}</strong><div className="delete-actions"><button type="button" className="button secondary" onClick={() => setDeleteTarget(undefined)}>取消</button><button type="button" className="button primary danger-button" disabled={busy} onClick={() => void removeTarget()}>{busy ? <LoaderCircle className="spin" /> : <Trash2 size={16} />}确认删除</button></div></div></Modal>}
    {toast && <div className="toast" role="status"><CheckCircle2 size={20} />{toast}<button type="button" className="icon-button" onClick={() => setToast('')} aria-label="关闭通知"><X size={16} /></button></div>}
  </div>;
}

function SourceDetail({ evidence, onVerify, busy }: { evidence: Evidence; onVerify: (locator: string, excerpt: string) => void; busy: boolean }) {
  const source = evidence.source;
  return <div className="evidence-detail"><div className="evidence-id"><span>{evidence.id}</span><span className={`verification ${source?.status}`}>{source?.status === 'verified' ? <Check size={14} /> : <CircleAlert size={14} />}{source?.status === 'verified' ? '已确认' : '待确认'}</span></div><h3>{cleanText(source?.title || evidence.sourceId)}</h3><p className="evidence-institution">{source?.institution}</p><dl><div><dt>地区与类型</dt><dd>{source ? MARKETS[source.market] : '—'} / {source?.sourceType}</dd></div><div><dt>原文定位</dt><dd>{evidence.locator}</dd></div><div><dt>发布日期</dt><dd>{source?.publishedAt || '原文未注明'}</dd></div><div><dt>抓取时间</dt><dd>{source?.retrievedAt ? new Date(source.retrievedAt).toLocaleString('zh-CN') : '—'}</dd></div></dl><blockquote>{cleanText(evidence.excerpt) || '该文件未自动提取文本，请打开本地快照核对。'}</blockquote><div className="hash"><span>SHA-256</span><code>{source?.contentHash || '无可用快照'}</code></div>{source?.error && <div className="source-warning"><CircleAlert size={16} />{cleanText(source.error)}</div>}<div className="evidence-links">{source?.url && <a href={source.url} target="_blank" rel="noreferrer"><ExternalLink size={16} />原始地址</a>}{source?.snapshotPath && <a href={`/api/sources/${source.id}/snapshot`} target="_blank" rel="noreferrer"><Database size={16} />本地快照</a>}</div>{source?.status !== 'verified' && source?.snapshotPath && <form className="verify-form" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); onVerify(String(form.get('locator')), String(form.get('excerpt'))); }}><label>原文定位<input name="locator" defaultValue={evidence.locator} required /></label><label>核对后的原文摘录<textarea name="excerpt" defaultValue={evidence.excerpt} rows={4} required /></label><button type="submit" className="button secondary" disabled={busy}><Check size={16} />确认原文</button></form>}</div>;
}

function Loading({ label }: { label: string }) {
  return <div className="loading" role="status"><LoaderCircle className="spin keep-motion" size={20} /><span>{label}</span><div className="loading-lines"><i /><i /><i /></div></div>;
}

function PolicyView({ sources, onSelect }: { sources: Source[]; onSelect: (source: Source) => void }) {
  return <div className="policy-view"><div className="view-intro"><h2>按地区阅读监管资料</h2><p>地区字段同时用于这里的分组和新建研究时的原始资料范围。</p></div><div className="policy-grid">{(['CN', 'US', 'EU'] as Market[]).map(market => <section key={market}><div className="policy-country"><span>{market}</span><div><h3>{MARKETS[market]}</h3><small>{sources.filter(source => source.market === market).length} 份已保存资料</small></div></div>{sources.filter(source => source.market === market).map(source => <button type="button" className="policy-card" key={source.id} onClick={() => onSelect(source)}><small>{source.institution}</small><b>{cleanText(source.title)}</b><p>{cleanText(source.excerpt).slice(0, 220) || '文件已保存，等待文本提取。'}</p><span className="policy-link">查看资料<ArrowRight size={16} /></span></button>)}</section>)}</div></div>;
}

function SourcesView({ sources, report, onSource, onAdd }: { sources: Source[]; report: Report | null; onSource: (source: Source) => void; onAdd: () => void }) {
  return <div className="evidence-view"><div className="view-intro"><h2>本地资料库</h2><p>网页与 PDF 保存在各自工作区，Agent 自主检索全文并通过同一份本地记录完成报告引用。</p></div>{sources.length ? <div className="source-table"><div className="source-tr head"><span>机构与文件</span><span>地区</span><span>文本状态</span><span>报告引用</span></div>{sources.map(source => { const count = report?.evidence?.filter(item => item.sourceId === source.id).length || 0; return <button type="button" className="source-tr" key={source.id} onClick={() => onSource(source)}><span><b>{cleanText(source.title)}</b><small>{source.institution}</small></span><span>{MARKETS[source.market]}</span><span className={source.excerpt ? 'verified-text' : 'warning-text'}>{source.excerpt ? '文本可检索' : '无可用文本'}</span><span>{String(count).padStart(2, '0')}<ArrowRight size={16} /></span></button>; })}</div> : <div className="empty-state"><Database size={28} /><h3>当前地区没有资料</h3><p>添加网页链接或本地文档，并选择对应地区。</p><button type="button" className="button primary" onClick={onAdd}>添加资料</button></div>}</div>;
}

function TasksView({ tasks, onOpen, onDelete }: { tasks: ResearchTask[]; onOpen: (id: string) => void; onDelete: (task: ResearchTask) => void }) {
  return <div className="tasks-view"><div className="view-intro"><h2>研究任务记录</h2><p>每次运行独立保存阶段计划、执行事件、报告版本和错误状态。</p></div>{!tasks.length ? <div className="empty-state"><Activity size={28} /><h3>还没有研究任务</h3><p>使用“新建研究”创建并确认阶段计划。</p></div> : <div className="task-list">{tasks.map(task => <div className="task-card" key={task.id}><div className="task-card-head"><span className={`status status-${task.status}`}>{statusText[task.status]}</span><div className="task-meta"><small>{new Date(task.createdAt).toLocaleString('zh-CN')}</small><button type="button" className="icon-button task-delete" onClick={() => onDelete(task)} aria-label={`删除任务记录 ${cleanText(task.question)}`} title={task.status === 'running' ? '中止并删除任务' : '删除任务记录'}><Trash2 size={15} /></button></div></div><h3>{cleanText(task.question)}</h3><p>{task.markets.map(market => MARKETS[market]).join(' / ')}</p>{task.error && <div className="task-error">{cleanText(task.error)}</div>}{task.reportId && <button type="button" className="text-button" onClick={() => onOpen(task.reportId!)}>打开生成报告<ArrowRight size={16} /></button>}</div>)}</div>}</div>;
}

type WorkbenchSettings = { configured: boolean; keyPreview: string; deepSeekConfigured: boolean; deepSeekKeyPreview: string; researchModel: string; deepSeekModel: 'deepseek-v4-pro' | 'deepseek-flash'; agentPrompts: Record<AgentId, string> };
function SettingsModal({ onClose, onDone }: { onClose: () => void; onDone: (removed: 'openrouter' | 'deepseek' | null) => void }) {
  const [settings, setSettings] = useState<WorkbenchSettings>();
  const [apiKey, setApiKey] = useState('');
  const [deepSeekApiKey, setDeepSeekApiKey] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { void api<WorkbenchSettings>('/api/settings').then(setSettings).catch(cause => setError((cause as Error).message)); }, []);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!settings) return;
    setBusy(true); setError('');
    try {
      const next = await api<WorkbenchSettings>('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ researchModel: settings.researchModel, deepSeekModel: settings.deepSeekModel, agentPrompts: settings.agentPrompts, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), ...(deepSeekApiKey.trim() ? { deepSeekApiKey: deepSeekApiKey.trim() } : {}) }) });
      setSettings(next); setApiKey(''); setDeepSeekApiKey(''); onDone(null);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm('确认移除本机保存的 OpenRouter 密钥？模型设置会保留。')) return;
    setBusy(true); setError('');
    try { await api('/api/settings/api-key', { method: 'DELETE' }); setApiKey(''); onDone('openrouter'); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  const removeDeepSeek = async () => {
    if (!window.confirm('确认移除本机保存的 DeepSeek 密钥？模型设置会保留。')) return;
    setBusy(true); setError('');
    try { await api('/api/settings/deepseek-key', { method: 'DELETE' }); setDeepSeekApiKey(''); onDone('deepseek'); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  const resetPrompt = async (id: AgentId) => {
    if (!window.confirm(`确认恢复${AGENTS[id].shortName} Agent 的默认系统提示词？`)) return;
    setBusy(true); setError('');
    try { setSettings(await api<WorkbenchSettings>(`/api/settings/agent-prompts/${id}`, { method: 'DELETE' })); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  return <Modal title="API、模型与 Agent 提示词" subtitle="密钥仅保存在本机；提示词修改只影响新研究" onClose={onClose}>{!settings ? <Loading label="正在读取安全配置" /> : <form className="settings-form" autoComplete="off" onSubmit={save}>
    <div className="key-status"><KeyRound size={20} /><div><b>{settings.configured ? 'OpenRouter 密钥已配置' : '尚未配置 OpenRouter 密钥'}</b><span>{settings.configured ? settings.keyPreview : '录入后会先校验，再保存到本机安全存储'}</span></div></div>
    <label className="field"><span>OpenRouter API Key</span><input type="password" name="openrouterApiKey" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder={settings.configured ? '留空以保留现有密钥' : 'sk-or-v1-...'} autoComplete="new-password" spellCheck={false} /></label>
    <label className="field"><span>OpenRouter 备用研究模型</span><input value={settings.researchModel} onChange={event => setSettings({ ...settings, researchModel: event.target.value })} required spellCheck={false} /><small className="field-help">配置 DeepSeek 后优先使用 DeepSeek；其后依次尝试本机 Kimi Coding Plan 与此 OpenRouter 备用模型</small></label>
    <div className="key-status"><KeyRound size={20} /><div><b>{settings.deepSeekConfigured ? 'DeepSeek 密钥已配置，研究任务优先使用 DeepSeek' : '尚未配置 DeepSeek 密钥'}</b><span>{settings.deepSeekConfigured ? settings.deepSeekKeyPreview : '密钥经官方接口校验后保存到本机安全存储'}</span></div></div>
    <label className="field"><span>DeepSeek API Key</span><input type="password" name="deepSeekApiKey" value={deepSeekApiKey} onChange={event => setDeepSeekApiKey(event.target.value)} placeholder={settings.deepSeekConfigured ? '留空以保留现有密钥' : 'sk-...'} autoComplete="new-password" spellCheck={false} /></label>
    <label className="field"><span>DeepSeek 研究模型</span><select value={settings.deepSeekModel} onChange={event => setSettings({ ...settings, deepSeekModel: event.target.value as WorkbenchSettings['deepSeekModel'] })}><option value="deepseek-v4-pro">DeepSeek V4 Pro · 最强研究与推理</option><option value="deepseek-flash">DeepSeek V4.1 Flash · 更快、更经济</option></select><small className="field-help">V4 Pro 支持 1M 上下文、思考模式和工具调用；配置密钥后优先于其他自动通道。</small></label>
    {(Object.keys(AGENTS) as AgentId[]).map(id => <label className="field agent-prompt-field" key={id}><span>{AGENTS[id].shortName} Agent 系统提示词</span><textarea value={settings.agentPrompts[id]} onChange={event => setSettings({ ...settings, agentPrompts: { ...settings.agentPrompts, [id]: event.target.value } })} rows={14} required spellCheck={false} /><small className="field-help">包含研究要求、表达原则和 Word 版式；与另一类 Agent 独立保存。</small><button type="button" className="text-button prompt-reset" disabled={busy} onClick={() => void resetPrompt(id)}><RefreshCw size={14} />恢复默认提示词</button></label>)}
    <div className="plan-note"><ShieldCheck size={20} /><div><b>不会上传到 GitHub</b><p>密钥不进入浏览器本地存储、SQLite、报告或日志。系统提示词仅保存在本机设置文件中。</p></div></div>
    {error && <div className="form-error" role="alert"><CircleAlert size={20} />{error}</div>}<button type="submit" className="button primary wide" disabled={busy}>{busy ? <LoaderCircle className="spin" /> : <Check size={18} />}保存全部设置</button>{settings.configured && <button type="button" className="button secondary wide danger-action" disabled={busy} onClick={() => void remove()}><Trash2 size={16} />移除 OpenRouter 密钥</button>}{settings.deepSeekConfigured && <button type="button" className="button secondary wide danger-action" disabled={busy} onClick={() => void removeDeepSeek()}><Trash2 size={16} />移除 DeepSeek 密钥</button>}
  </form>}</Modal>;
}

function ResearchModal({ agentId, overview, onClose, onDone }: { agentId: AgentId; overview: Overview; onClose: () => void; onDone: (id: string) => void }) {
  const [question, setQuestion] = useState(agentId === 'ct' ? '调研手术机器人行业的监管路径、核心技术与代表产品' : '调研 GLP-1 药物的监管状态、作用机制与临床管线');
  const [markets, setMarkets] = useState<Market[]>(['CN', 'US', 'EU']);
  const [webSearch, setWebSearch] = useState(true);
  const [qualityCheck, setQualityCheck] = useState(false);
  const [task, setTask] = useState<ResearchTask>();
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [stream, setStream] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const finished = useRef(false);

  useEffect(() => {
    if (!task || task.status !== 'running') return;
    const source = new EventSource(`/api/research/${task.id}/events`);
    source.onmessage = event => {
      const data = JSON.parse(event.data) as TaskEvent;
      if (data.type === 'delta') { const delta = data.data as { delta: string }; setStream(value => (value + delta.delta).slice(-10000)); }
      else setEvents(old => [...old, data]);
      if (data.type === 'done' || data.type === 'needs_review') {
        const id = (data.data as any)?.reportId;
        if (id && !finished.current) { finished.current = true; setTimeout(() => onDone(id), 700); }
      }
      if (data.type === 'error') setError((data.data as any)?.message || '执行失败');
    };
    source.onerror = () => { if (!finished.current) setError('事件连接中断，可在任务记录中查看最终状态。'); };
    return () => source.close();
  }, [task?.id, task?.status]);

  const create = async () => {
    setBusy(true); setError('');
    try { const created = await api<ResearchTask>('/api/research', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agentId, question, markets, webSearch, qualityCheck }) }); setTask(created); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!task) return;
    setBusy(true); setError('');
    try { await api(`/api/research/${task.id}/confirm`, { method: 'POST' }); setTask({ ...task, status: 'running' }); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  const sourceCount = overview.sources.filter(source => source.status !== 'unavailable' && source.excerpt && (markets.includes(source.market) || source.market === 'GLOBAL')).length;

  return <Modal title="新建研究任务" subtitle={`${AGENTS[agentId].shortName}，先规划再检索`} onClose={onClose}><div className="research-steps"><span className={!task ? 'active' : ''}>1. 研究问题</span><i /><span className={task?.status === 'planned' ? 'active' : ''}>2. 确认计划</span><i /><span className={task?.status === 'running' ? 'active' : ''}>3. 执行研究</span></div>{!task ? <><label className="field"><span>具体垂类与研究问题</span><textarea value={question} onChange={event => setQuestion(event.target.value)} rows={4} placeholder={agentId === 'ct' ? '例如：手术机器人、连续血糖监测、内窥镜' : '例如：GLP-1、ADC、阿尔茨海默病药物'} /><small className="field-help">支持输入研究报告篇幅</small></label><fieldset className="field market-field"><legend>原始资料地区</legend><div className="market-checks">{(['CN', 'US', 'EU'] as Market[]).map(market => <label key={market}><input type="checkbox" checked={markets.includes(market)} onChange={() => setMarkets(old => old.includes(market) ? old.filter(item => item !== market) : [...old, market])} /><span><Check size={16} />{MARKETS[market]}</span></label>)}</div></fieldset><label className="web-toggle"><input type="checkbox" checked={webSearch} onChange={event => setWebSearch(event.target.checked)} /><span><b>启用网络搜索</b><small>确认计划后由 Pi 按需调用 web_search 和 web_fetch 补查；网页入库后由 Agent 与本地原文共同阅读和综合。</small></span></label><label className="web-toggle"><input type="checkbox" checked={qualityCheck} onChange={event => setQualityCheck(event.target.checked)} /><span><b>成稿质量检查</b><small>检查政策、技术、市场、投资、引用依据、表达方式与指定篇幅，并由 Agent 针对性修复。</small></span></label><div className="plan-note"><Database size={20} /><div><b>当前地区有 {sourceCount} 份原始资料</b><p>Agent 先生成针对本问题的阶段计划；确认后自主使用 grep、find、read 检索并阅读对应地区的原始资料。</p></div></div><button type="button" className="button primary wide" disabled={busy || !markets.length || question.trim().length < 4} onClick={() => void create()}>{busy ? <LoaderCircle className="spin" /> : <Sparkles size={18} />}{busy ? '正在生成阶段计划…' : '生成研究计划'}</button></> : task.status === 'planned' ? <><div className="plan-title"><span>研究目标</span><b>{cleanText(task.plan.objective || task.question)}</b></div><p className="plan-output">建议形式：{cleanText(task.plan.format || task.plan.output)}</p><p className="plan-output">目标篇幅：{cleanText(task.plan.targetLength || '正文约 6000～8000 字')}</p><ol className="plan-list">{task.plan.steps.map((step, index) => <li key={`${index}-${step}`}><span>{index + 1}</span>{cleanText(step)}</li>)}</ol>{task.plan.outline?.length ? <div className="plan-outline"><span>最终报告目录</span><ol>{task.plan.outline.map((item, index) => <li key={index}>{cleanText(item)}</li>)}</ol></div> : null}<div className="selected-evidence"><span>本地原始资料</span><p>不做预选、切片或相关性排序；执行时由 Agent 自主检索目录并阅读全文。</p></div><div className="plan-note"><ShieldCheck size={20} /><div><b>当前地区有 {sourceCount} 份原始资料</b><p>不预先选择上下文，地区范围为 {task.markets.map(market => MARKETS[market]).join('、')}。{task.plan.webSearch ? '确认后由 Pi 自主检索本地原文并按需联网补查。' : '本次仅由 Pi 自主检索本地原文。'}</p></div></div><button type="button" className="button primary wide" disabled={busy} onClick={() => void confirm()}>{busy ? <LoaderCircle className="spin" /> : <Send size={18} />}确认并执行研究</button></> : <><div className="run-heading"><LoaderCircle className="spin keep-motion" /><div><b>Agent 正在研究</b><span>计划已确认，资料和事件实时写入本地。</span></div></div><div className="event-log">{events.filter(event => event.type !== 'end').map(event => <div key={event.seq}><span>{new Date(event.createdAt).toLocaleTimeString('zh-CN')}</span><p>{cleanText(event.message)}</p></div>)}</div>{stream && <pre className="stream-output">{stream.slice(-2500)}</pre>}</>}{error && <div className="form-error" role="alert"><CircleAlert size={20} />{cleanText(error)}</div>}</Modal>;
}

function SourceModal({ agentId, onClose, onDone }: { agentId: AgentId; onClose: () => void; onDone: () => void }) {
  const [tab, setTab] = useState<'url' | 'file'>('url');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      if (tab === 'url') await api(`/api/agents/${agentId}/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(form)) });
      else await api(`/api/agents/${agentId}/import`, { method: 'POST', body: form });
      onDone();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  return <Modal title="添加研究资料" subtitle="保存原始文件并提取可检索文本" onClose={onClose}><div className="modal-tabs" role="tablist" aria-label="资料添加方式"><button type="button" role="tab" aria-selected={tab === 'url'} className={tab === 'url' ? 'active' : ''} onClick={() => setTab('url')}><Link2 size={18} />网页链接</button><button type="button" role="tab" aria-selected={tab === 'file'} className={tab === 'file' ? 'active' : ''} onClick={() => setTab('file')}><Upload size={18} />本地文档</button></div><form onSubmit={submit} className="source-form"><label className="field"><span>资料标题</span><input name="title" placeholder="例如：产品审评报告" /></label><label className="field"><span>发布机构</span><input name="institution" placeholder="例如：国家药品监督管理局" /></label>{tab === 'url' ? <label className="field"><span>安全网页地址</span><input name="url" type="url" required placeholder="https://" /></label> : <><label className="field file-field"><span>本地文件</span><input name="file" type="file" required accept=".pdf,.html,.htm,.csv,.json,.txt" /></label><label className="field"><span>原文地址（可选）</span><input name="url" type="url" placeholder="https://" /></label></>}<div className="form-row"><label className="field"><span>资料地区</span><select name="market" defaultValue="CN"><option value="CN">中国</option><option value="US">美国</option><option value="EU">欧洲</option><option value="GLOBAL">通用</option></select></label><label className="field"><span>发布日期（可选）</span><input name="publishedAt" type="date" /></label></div><div className="plan-note"><ShieldCheck size={20} /><div><b>保存后即可由 Agent 自主检索</b><p>自动提取的内容保留待确认状态；人工确认前，生成报告会标为待复核。扫描件需要先转换为可检索文本。</p></div></div>{error && <div className="form-error" role="alert"><CircleAlert size={20} />{cleanText(error)}</div>}<button type="submit" className="button primary wide" disabled={busy}>{busy ? <LoaderCircle className="spin" /> : <Database size={18} />}{busy ? '正在提取并保存原文…' : `保存到${AGENTS[agentId].shortName}资料库`}</button></form></Modal>;
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const cancel = (event: Event) => { event.preventDefault(); onClose(); };
    dialog.addEventListener('cancel', cancel);
    return () => dialog.removeEventListener('cancel', cancel);
  }, [onClose]);
  return <dialog ref={ref} className="modal" aria-labelledby="modal-title" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-head"><div><h2 id="modal-title">{title}</h2><p>{subtitle}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="关闭"><X size={20} /></button></div><div className="modal-body">{children}</div></dialog>;
}
