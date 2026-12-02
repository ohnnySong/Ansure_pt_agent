import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import type { AgentId, Evidence, Market, Report, ReportContent, ResearchPlan, ResearchTask, Source, TaskEvent, Metric } from '@research/shared';

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const DATA_ROOT = resolve(process.env.RESEARCH_DATA_DIR || resolve(PROJECT_ROOT, 'data'));
mkdirSync(DATA_ROOT, { recursive: true });

export const db = new DatabaseSync(resolve(DATA_ROOT, 'research.sqlite'));
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
db.exec(`
CREATE TABLE IF NOT EXISTS sources (
 id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, market TEXT NOT NULL, institution TEXT NOT NULL,
 title TEXT NOT NULL, url TEXT NOT NULL, source_type TEXT NOT NULL, published_at TEXT,
 retrieved_at TEXT NOT NULL, content_hash TEXT NOT NULL, snapshot_path TEXT NOT NULL,
 excerpt TEXT NOT NULL, status TEXT NOT NULL, error TEXT
);
CREATE TABLE IF NOT EXISTS evidence (
 id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id), agent_id TEXT NOT NULL,
 locator TEXT NOT NULL, excerpt TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS metrics (
 id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL REFERENCES evidence(id), agent_id TEXT NOT NULL,
 label TEXT NOT NULL, raw_value TEXT NOT NULL, unit TEXT NOT NULL, display_value TEXT NOT NULL,
 market TEXT NOT NULL, period TEXT NOT NULL, formula TEXT
);
CREATE TABLE IF NOT EXISTS reports (
 id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, title TEXT NOT NULL, question TEXT NOT NULL,
 status TEXT NOT NULL, as_of TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 version INTEGER NOT NULL, content_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS report_sources (report_id TEXT NOT NULL REFERENCES reports(id), source_id TEXT NOT NULL REFERENCES sources(id), PRIMARY KEY(report_id, source_id));
CREATE TABLE IF NOT EXISTS tasks (
 id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, question TEXT NOT NULL, markets_json TEXT NOT NULL,
 plan_json TEXT NOT NULL, status TEXT NOT NULL, report_id TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS task_events (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL REFERENCES tasks(id), type TEXT NOT NULL,
 message TEXT NOT NULL, data_json TEXT, created_at TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS sources_fts USING fts5(source_id UNINDEXED, agent_id UNINDEXED, title, institution, excerpt);
CREATE INDEX IF NOT EXISTS idx_sources_agent ON sources(agent_id);
CREATE INDEX IF NOT EXISTS idx_evidence_agent ON evidence(agent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_agent ON tasks(agent_id);
`);

const now = () => new Date().toISOString();
const parse = <T>(value: unknown, fallback: T): T => { try { return JSON.parse(String(value)) as T; } catch { return fallback; } };
const sourceRow = (r: any): Source => ({ id:r.id, agentId:r.agent_id, market:r.market, institution:r.institution, title:r.title, url:r.url, sourceType:r.source_type, publishedAt:r.published_at || undefined, retrievedAt:r.retrieved_at, contentHash:r.content_hash, snapshotPath:r.snapshot_path, excerpt:r.excerpt, status:r.status, error:r.error || undefined });
const evidenceRow = (r: any): Evidence => ({ id:r.id, sourceId:r.source_id, agentId:r.agent_id, locator:r.locator, excerpt:r.excerpt, createdAt:r.created_at });
const metricRow = (r: any): Metric => ({ id:r.id, evidenceId:r.evidence_id, agentId:r.agent_id, label:r.label, rawValue:r.raw_value, unit:r.unit, displayValue:r.display_value, market:r.market, period:r.period, formula:r.formula || undefined });

export function agentRoot(agentId: AgentId) { const p = resolve(DATA_ROOT, agentId); mkdirSync(resolve(p, 'snapshots'), { recursive:true }); mkdirSync(resolve(p, 'exports'), { recursive:true }); mkdirSync(resolve(p, 'sessions'), { recursive:true }); return p; }
export function listSources(agentId: AgentId) { return db.prepare('SELECT * FROM sources WHERE agent_id=? ORDER BY market, institution').all(agentId).map(sourceRow); }
export function getSource(id: string) { const r = db.prepare('SELECT * FROM sources WHERE id=?').get(id); return r ? sourceRow(r) : undefined; }
export function listEvidence(agentId: AgentId, sourceIds?: string[]) { const rows=sourceIds?.length ? db.prepare(`SELECT * FROM evidence WHERE agent_id=? AND source_id IN (${sourceIds.map(()=>'?').join(',')})`).all(agentId,...sourceIds) : db.prepare('SELECT * FROM evidence WHERE agent_id=?').all(agentId); return rows.map(evidenceRow); }
export function addSource(input: Omit<Source, 'id'|'retrievedAt'> & { id?: string; retrievedAt?: string }) {
 const id=input.id || randomUUID(); const retrievedAt=input.retrievedAt || now();
 db.prepare(`INSERT INTO sources(id,agent_id,market,institution,title,url,source_type,published_at,retrieved_at,content_hash,snapshot_path,excerpt,status,error)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET market=excluded.market,institution=excluded.institution,title=excluded.title,url=excluded.url,source_type=excluded.source_type,published_at=excluded.published_at,retrieved_at=excluded.retrieved_at,content_hash=excluded.content_hash,snapshot_path=excluded.snapshot_path,excerpt=excluded.excerpt,status=excluded.status,error=excluded.error`)
 .run(id,input.agentId,input.market,input.institution,input.title,input.url,input.sourceType,input.publishedAt||null,retrievedAt,input.contentHash,input.snapshotPath,input.excerpt,input.status,input.error||null);
 db.prepare('DELETE FROM sources_fts WHERE source_id=?').run(id);
 db.prepare('INSERT INTO sources_fts(source_id,agent_id,title,institution,excerpt) VALUES(?,?,?,?,?)').run(id,input.agentId,input.title,input.institution,input.excerpt);
 return getSource(id)!;
}
export function verifySource(id:string,locator:string,excerpt:string){const source=getSource(id);if(!source)throw new Error('来源不存在');if(!source.snapshotPath)throw new Error('没有快照，不能标记为已核验');if(locator.trim().length<2||excerpt.trim().length<4)throw new Error('请提供原文定位和摘录');db.prepare("UPDATE sources SET status='verified',error=NULL,excerpt=? WHERE id=?").run(excerpt,id);db.prepare('UPDATE evidence SET locator=?,excerpt=? WHERE source_id=?').run(locator,excerpt,id);db.prepare('DELETE FROM sources_fts WHERE source_id=?').run(id);db.prepare('INSERT INTO sources_fts(source_id,agent_id,title,institution,excerpt) VALUES(?,?,?,?,?)').run(id,source.agentId,source.title,source.institution,excerpt);return getSource(id)!;}
export function addEvidence(input: Omit<Evidence,'id'|'createdAt'|'source'> & {id?:string}) { const id=input.id||randomUUID(); db.prepare('INSERT OR REPLACE INTO evidence(id,source_id,agent_id,locator,excerpt,created_at) VALUES(?,?,?,?,?,?)').run(id,input.sourceId,input.agentId,input.locator,input.excerpt,now()); return db.prepare('SELECT * FROM evidence WHERE id=?').get(id) as any; }
export function addMetric(input: Omit<Metric,'id'|'evidence'> & {id?:string}) { const id=input.id||randomUUID(); db.prepare('INSERT OR REPLACE INTO metrics(id,evidence_id,agent_id,label,raw_value,unit,display_value,market,period,formula) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,input.evidenceId,input.agentId,input.label,input.rawValue,input.unit,input.displayValue,input.market,input.period,input.formula||null); }
export function saveReport(input: {id?:string;agentId:AgentId;title:string;question:string;status:Report['status'];asOf:string;content:ReportContent;sourceIds:string[]}) {
 const id=input.id||randomUUID(); const time=now();
 const existing=db.prepare('SELECT version FROM reports WHERE id=?').get(id) as any;
 if(existing) db.prepare('UPDATE reports SET title=?,question=?,status=?,as_of=?,updated_at=?,version=?,content_json=? WHERE id=?').run(input.title,input.question,input.status,input.asOf,time,existing.version+1,JSON.stringify(input.content),id);
 else db.prepare('INSERT INTO reports(id,agent_id,title,question,status,as_of,created_at,updated_at,version,content_json) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,input.agentId,input.title,input.question,input.status,input.asOf,time,time,1,JSON.stringify(input.content));
 db.prepare('DELETE FROM report_sources WHERE report_id=?').run(id);
 for(const sid of new Set(input.sourceIds)) db.prepare('INSERT INTO report_sources(report_id,source_id) VALUES(?,?)').run(id,sid);
 return getReport(id)!;
}
export function getReport(id:string):Report|undefined {
 const r=db.prepare('SELECT * FROM reports WHERE id=?').get(id) as any; if(!r)return;
 const sources=db.prepare('SELECT s.* FROM sources s JOIN report_sources rs ON rs.source_id=s.id WHERE rs.report_id=? ORDER BY s.market,s.institution').all(id).map(sourceRow);
 const sourceIds=sources.map(s=>s.id);
 const evidence=(sourceIds.length?db.prepare(`SELECT * FROM evidence WHERE source_id IN (${sourceIds.map(()=>'?').join(',')})`).all(...sourceIds):[]).map(evidenceRow);
 evidence.forEach(e=>{e.source=sources.find(s=>s.id===e.sourceId);});
 const evidenceIds=evidence.map(e=>e.id);
 const metrics=(evidenceIds.length?db.prepare(`SELECT * FROM metrics WHERE evidence_id IN (${evidenceIds.map(()=>'?').join(',')})`).all(...evidenceIds):[]).map(metricRow);
 metrics.forEach(m=>{m.evidence=evidence.find(e=>e.id===m.evidenceId);});
 return {id:r.id,agentId:r.agent_id,title:r.title,question:r.question,status:r.status,asOf:r.as_of,createdAt:r.created_at,updatedAt:r.updated_at,version:r.version,content:parse<ReportContent>(r.content_json,{executiveSummary:[],sections:[],gaps:[]}),sources,evidence,metrics};
}
export function deleteReport(id:string) {const existing=getReport(id);if(!existing)return false;db.exec('BEGIN');try{db.prepare('UPDATE tasks SET report_id=NULL WHERE report_id=?').run(id);db.prepare('DELETE FROM report_sources WHERE report_id=?').run(id);db.prepare('DELETE FROM reports WHERE id=?').run(id);db.exec('COMMIT');return true;}catch(error){db.exec('ROLLBACK');throw error;}}
export function markReportStatus(id:string,status:Report['status']){db.prepare('UPDATE reports SET status=?,updated_at=? WHERE id=?').run(status,now(),id);}
export function listReports(agentId:AgentId) { return db.prepare("SELECT id,agent_id,title,question,status,as_of,created_at,updated_at,version FROM reports WHERE agent_id=? ORDER BY CASE WHEN id LIKE 'demo-%' THEN 0 ELSE 1 END, updated_at DESC").all(agentId).map((r:any)=>({id:r.id,agentId:r.agent_id,title:r.title,question:r.question,status:r.status,asOf:r.as_of,createdAt:r.created_at,updatedAt:r.updated_at,version:r.version})); }
export function createTask(agentId:AgentId,question:string,markets:Market[],plan:ResearchPlan) { const id=randomUUID(),time=now(); db.prepare('INSERT INTO tasks(id,agent_id,question,markets_json,plan_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(id,agentId,question,JSON.stringify(markets),JSON.stringify(plan),'planned',time,time);return getTask(id)!; }
const taskRow=(r:any):ResearchTask=>({id:r.id,agentId:r.agent_id,question:r.question,markets:parse(r.markets_json,[]),plan:parse(r.plan_json,{objective:'',markets:[],steps:[],sourceIds:[],output:''}),status:r.status,reportId:r.report_id||undefined,error:r.error||undefined,createdAt:r.created_at,updatedAt:r.updated_at});
export function getTask(id:string) {const r=db.prepare('SELECT * FROM tasks WHERE id=?').get(id);return r?taskRow(r):undefined;}
export function listTasks(agentId:AgentId) {return db.prepare('SELECT * FROM tasks WHERE agent_id=? ORDER BY created_at DESC LIMIT 30').all(agentId).map(taskRow);}
export function updateTask(id:string,status:ResearchTask['status'],reportId?:string,error?:string) {db.prepare('UPDATE tasks SET status=?,report_id=COALESCE(?,report_id),error=?,updated_at=? WHERE id=?').run(status,reportId||null,error||null,now(),id);}
export function deleteTask(id:string) {const existing=getTask(id);if(!existing)return false;if(existing.status==='running')throw new Error('执行中的任务不能删除');db.exec('BEGIN');try{db.prepare('DELETE FROM task_events WHERE task_id=?').run(id);db.prepare('DELETE FROM tasks WHERE id=?').run(id);db.exec('COMMIT');return true;}catch(error){db.exec('ROLLBACK');throw error;}}
export function addTaskEvent(taskId:string,type:string,message:string,data?:unknown) {db.prepare('INSERT INTO task_events(task_id,type,message,data_json,created_at) VALUES(?,?,?,?,?)').run(taskId,type,message,data===undefined?null:JSON.stringify(data),now());}
export function taskEvents(taskId:string,after=0):TaskEvent[] {return db.prepare('SELECT * FROM task_events WHERE task_id=? AND seq>? ORDER BY seq').all(taskId,after).map((r:any)=>({seq:r.seq,taskId:r.task_id,type:r.type,message:r.message,data:parse(r.data_json,undefined),createdAt:r.created_at}));}
export function searchSources(agentId:AgentId,query:string) {const safe=query.replace(/["*]/g,' ').trim();if(!safe)return[];const ftsQuery=safe.split(/\s+/).filter(Boolean).map(token=>`"${token.replaceAll('"','""')}"`).join(' OR ');return db.prepare('SELECT s.* FROM sources s JOIN sources_fts f ON s.id=f.source_id WHERE f.agent_id=? AND sources_fts MATCH ? LIMIT 30').all(agentId,ftsQuery).map(sourceRow);}
export function resetForTests(){db.exec('DELETE FROM task_events; DELETE FROM tasks; DELETE FROM report_sources; DELETE FROM reports; DELETE FROM metrics; DELETE FROM evidence; DELETE FROM sources_fts; DELETE FROM sources;');}
