import express from 'express';
import multer from 'multer';
import { existsSync } from 'node:fs';
import { readFile, readdir, unlink } from 'node:fs/promises';
import { resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { AGENTS, isAgentId, type Market } from '@research/shared';
import { VERSION } from '@earendil-works/pi-coding-agent';
import { agentRoot, createTask, deleteReport, deleteTask, getReport, getSource, getTask, listReports, listSources, listTasks, markReportStatus, saveReport, taskEvents, verifySource } from './db.js';
import { AGENT_CONFIG, agentDomainError } from './agents.js';
import { seedAll } from './seed.js';
import { importOfficialFile, ingestUrl, readSnapshot, checkSource, SourceAccessError } from './sources.js';
import { cancelResearch, generateResearchPlan, getResearchModelStatus, runResearch, streamTask } from './research.js';
import { auditReport } from './audit.js';
import { exportEvidencePack, exportPdf, reportHtml, reportMarkdown } from './exporters.js';
import { exportDocx } from './word.js';
import { clearDeepSeekKey, clearOpenRouterKey, deepSeekKeyPreview, getDeepSeekKey, getOpenRouterKey, getWorkbenchSettings, openRouterKeyPreview, resetAgentSystemPrompt, saveDeepSeekKey, saveOpenRouterKey, saveWorkbenchSettings } from './secrets.js';
import { configureResearchNetwork } from './network.js';

const app=express();app.disable('x-powered-by');app.use(express.json({limit:'1mb'}));
configureResearchNetwork();
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:15_000_000}});
const asyncRoute=(handler:(req:express.Request,res:express.Response)=>Promise<unknown>)=>(req:express.Request,res:express.Response,next:express.NextFunction)=>handler(req,res).catch(next);
const agentParam=(value:string|string[])=>{const id=Array.isArray(value)?value[0]:value;if(!isAgentId(id))throw new SourceAccessError('未知 Agent');return id;};
const marketParam=(value:unknown):Market=>{const market=String(value||'GLOBAL') as Market;if(!['CN','US','EU','GLOBAL'].includes(market))throw new SourceAccessError('资料地区必须是 CN、US、EU 或 GLOBAL');return market;};
const marketsParam=(value:unknown):Market[]=>{const values=Array.isArray(value)?value:['CN','US','EU'];const markets=[...new Set(values.map(marketParam))].filter(m=>m!=='GLOBAL');if(!markets.length)throw new SourceAccessError('请至少选择一个调研地区');return markets;};
app.get('/api/health',(_req,res)=>res.json({ok:true,piVersion:VERSION,researchModel:getResearchModelStatus(),wordSkill:'docx',storage:'SQLite'}));
const settingsResponse=()=>({configured:Boolean(getOpenRouterKey()),keyPreview:openRouterKeyPreview(),deepSeekConfigured:Boolean(getDeepSeekKey()),deepSeekKeyPreview:deepSeekKeyPreview(),...getWorkbenchSettings()});
app.get('/api/settings',(_req,res)=>res.json(settingsResponse()));
app.post('/api/settings',asyncRoute(async(req,res)=>{
 const current=getWorkbenchSettings();
 const researchModel=String(req.body.researchModel||current.researchModel).trim();
 if(!/^[a-zA-Z0-9][a-zA-Z0-9./:_-]{1,150}$/.test(researchModel))throw new SourceAccessError('模型 ID 格式无效');
 const deepSeekModel=String(req.body.deepSeekModel||current.deepSeekModel).trim();
 if(!['deepseek-v4-pro','deepseek-flash'].includes(deepSeekModel))throw new SourceAccessError('DeepSeek 模型仅支持 deepseek-v4-pro 或 deepseek-flash');
 const agentPrompts={ct:String(req.body.agentPrompts?.ct??current.agentPrompts.ct).trim(),'depression-drug':String(req.body.agentPrompts?.['depression-drug']??current.agentPrompts['depression-drug']).trim()};
 for(const prompt of Object.values(agentPrompts))if(prompt.length<20||prompt.length>50000)throw new SourceAccessError('Agent 系统提示词需为 20～50000 个字符');
 const apiKey=String(req.body.apiKey||'').trim(),deepSeekApiKey=String(req.body.deepSeekApiKey||'').trim();
 configureResearchNetwork();
 if(apiKey){
  if(apiKey.length<20)throw new SourceAccessError('OpenRouter API Key 格式不完整');
  const response=await fetch('https://openrouter.ai/api/v1/auth/key',{headers:{Authorization:`Bearer ${apiKey}`},signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new SourceAccessError(`OpenRouter 密钥校验失败（HTTP ${response.status}）`);
 }
 if(deepSeekApiKey){
  if(deepSeekApiKey.length<20)throw new SourceAccessError('DeepSeek API Key 格式不完整');
  const response=await fetch('https://api.deepseek.com/models',{headers:{Authorization:`Bearer ${deepSeekApiKey}`},signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new SourceAccessError(`DeepSeek 密钥校验失败（HTTP ${response.status}）`);
 }
 if(apiKey)saveOpenRouterKey(apiKey);
 if(deepSeekApiKey)saveDeepSeekKey(deepSeekApiKey);
 saveWorkbenchSettings({researchModel,deepSeekModel,agentPrompts});
 res.json(settingsResponse());
}));
app.delete('/api/settings/agent-prompts/:id',(req,res)=>{const id=agentParam(req.params.id);resetAgentSystemPrompt(id);res.json(settingsResponse());});
app.delete('/api/settings/api-key',(_req,res)=>{clearOpenRouterKey();res.json(settingsResponse());});
app.delete('/api/settings/deepseek-key',(_req,res)=>{clearDeepSeekKey();res.json(settingsResponse());});
app.get('/api/agents',(_req,res)=>res.json(Object.entries(AGENTS).map(([id,agent])=>({id,...agent,reports:listReports(id as any).length,sources:listSources(id as any).length,allowedHosts:AGENT_CONFIG[id as keyof typeof AGENT_CONFIG].allowedHosts}))));
app.get('/api/agents/:id/overview',(req,res)=>{const id=agentParam(req.params.id);res.json({id,...AGENTS[id],reports:listReports(id),tasks:listTasks(id),sources:listSources(id),allowedHosts:AGENT_CONFIG[id].allowedHosts});});
app.get('/api/agents/:id/search',(req,res)=>{const id=agentParam(req.params.id);const query=String(req.query.q||'');const matches=new Set((listSources(id).filter(s=>`${s.title}${s.institution}${s.excerpt}`.toLowerCase().includes(query.toLowerCase()))).map(s=>s.id));res.json(listSources(id).filter(s=>matches.has(s.id)));});
app.post('/api/agents/:id/sources',asyncRoute(async(req,res)=>{const id=agentParam(req.params.id);const source=await ingestUrl(id,{url:String(req.body.url||'').trim(),market:marketParam(req.body.market),institution:String(req.body.institution||'本地资料').trim(),title:String(req.body.title||req.body.url||'未命名资料').trim(),sourceType:req.body.sourceType,publishedAt:req.body.publishedAt});res.status(201).json(source);}));
app.post('/api/agents/:id/import',upload.single('file'),asyncRoute(async(req,res)=>{const id=agentParam(req.params.id);if(!req.file)throw new SourceAccessError('请选择 PDF 或其他支持的文件');const source=await importOfficialFile(id,{buffer:req.file.buffer,filename:req.file.originalname,url:String(req.body.url||'').trim(),market:marketParam(req.body.market),institution:String(req.body.institution||'本地导入').trim(),title:String(req.body.title||req.file.originalname).trim(),publishedAt:req.body.publishedAt});res.status(201).json(source);}));
app.post('/api/sources/:id/verify',(req,res)=>{const source=verifySource(String(req.params.id),String(req.body.locator||''),String(req.body.excerpt||''));res.json(source);});
app.get('/api/sources/:id/snapshot',asyncRoute(async(req,res)=>{const source=getSource(String(req.params.id));if(!source){res.status(404).json({error:'来源不存在'});return;}const data=await readSnapshot(source);const ext=extname(source.snapshotPath);res.type(ext==='.json'?'application/json':ext==='.pdf'?'application/pdf':'text/html').send(data);}));
app.get('/api/reports/:id',(req,res)=>{const report=getReport(String(req.params.id));if(!report){res.status(404).json({error:'报告不存在'});return;}res.json({...report,audit:auditReport(report)});});
app.delete('/api/reports/:id',asyncRoute(async(req,res)=>{const report=getReport(String(req.params.id));if(!report){res.status(404).json({error:'报告不存在'});return;}deleteReport(report.id);const dir=resolve(agentRoot(report.agentId),'exports');for(const file of await readdir(dir))if(file.startsWith(`${report.id}-v`))await unlink(resolve(dir,file)).catch(()=>undefined);res.json({ok:true});}));
app.get('/api/reports/:id/export/:format',asyncRoute(async(req,res)=>{const report=getReport(String(req.params.id));if(!report){res.status(404).json({error:'报告不存在'});return;}if(auditReport(report).some(f=>f.code==='empty-report')){res.status(409).json({error:'空报告不能导出'});return;}if(req.params.format==='md'){res.type('text/markdown').attachment(`${report.id}-v${report.version}.md`).send(reportMarkdown(report));return;}if(req.params.format==='html'){res.type('html').send(reportHtml(report));return;}if(req.params.format==='pdf'){res.download(await exportPdf(report));return;}if(req.params.format==='docx'){res.type('application/vnd.openxmlformats-officedocument.wordprocessingml.document').attachment(`${report.id}-v${report.version}.docx`).send(await exportDocx(report));return;}if(req.params.format==='evidence'){res.download(await exportEvidencePack(report));return;}res.status(400).json({error:'支持 md、docx、html、pdf、evidence'});}));
app.post('/api/reports/:id/refresh',asyncRoute(async(req,res)=>{const report=getReport(String(req.params.id));if(!report){res.status(404).json({error:'报告不存在'});return;}const checks=[];for(const source of report.sources||[])checks.push(await checkSource(source));const changed=checks.filter(c=>c.changed);const content=structuredClone(report.content);content.gaps.push(`更新检查：${changed.length} 条来源内容哈希发生变化，${checks.filter(c=>c.error).length} 条来源访问失败。新版本需要人工复核。`);const next=saveReport({agentId:report.agentId,title:report.title,question:report.question,status:'needs_review',asOf:new Date().toISOString().slice(0,10),content,sourceIds:[...(report.sources||[]).map(s=>s.id),...checks.map(c=>c.fresh?.id).filter((x):x is string=>Boolean(x))]});res.status(201).json({report:next,checks});}));
app.get('/api/agents/:id/media/:file',asyncRoute(async(req,res)=>{const id=agentParam(req.params.id);const file=String(req.params.file);if(file!==basename(file)||!/^[a-z0-9-]+\.(png|jpg|jpeg|webp)$/.test(file)){res.status(400).json({error:'无效媒体文件'});return;}res.type(extname(file)).send(await readFile(resolve(agentRoot(id),'exports',file)));}));
app.post('/api/research',asyncRoute(async(req,res)=>{const agentId=agentParam(String(req.body.agentId));const question=String(req.body.question||'').trim();if(question.length<4)throw new SourceAccessError('请提供具体垂类或研究问题（至少 4 个字符）');const markets=marketsParam(req.body.markets);const domainError=agentDomainError(agentId,question);if(domainError)throw new SourceAccessError(domainError);const plan=await generateResearchPlan(agentId,question,markets);plan.webSearch=req.body.webSearch!==false;plan.qualityCheck=req.body.qualityCheck===true;const task=createTask(agentId,question,markets,plan);res.status(201).json(task);}));
app.get('/api/research/:id',(req,res)=>{const task=getTask(req.params.id);if(!task){res.status(404).json({error:'任务不存在'});return;}res.json({...task,events:taskEvents(task.id)});});
app.post('/api/research/:id/confirm',(req,res)=>{const task=getTask(req.params.id);if(!task){res.status(404).json({error:'任务不存在'});return;}if(task.status!=='planned'){res.status(409).json({error:'任务已经执行'});return;}setImmediate(()=>void runResearch(task.id));res.status(202).json({...task,status:'running'});});
app.delete('/api/research/:id',asyncRoute(async(req,res)=>{try{const id=String(req.params.id);if(getTask(id)?.status==='running')await cancelResearch(id);if(!deleteTask(id)){res.status(404).json({error:'任务不存在'});return;}res.json({ok:true});}catch(error){throw new SourceAccessError(error instanceof Error?error.message:String(error));}}));
app.get('/api/research/:id/events',(req,res)=>{const task=getTask(req.params.id);if(!task){res.status(404).json({error:'任务不存在'});return;}res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});res.write('retry: 1500\n\n');const close=streamTask(task.id,event=>res.write(`data: ${JSON.stringify(event)}\n\n`));req.on('close',close);});
app.use((error:Error,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{console.error(error);res.status(error instanceof SourceAccessError?400:500).json({error:error.message||'服务器错误'});});
const webDist=resolve(dirname(fileURLToPath(import.meta.url)),'../../web/dist');if(existsSync(webDist)){app.use(express.static(webDist));app.use((req,res,next)=>{if(req.method==='GET'&&!req.path.startsWith('/api/'))res.sendFile(resolve(webDist,'index.html'));else next();});}
const port=Number(process.env.PORT||8787),host=process.env.HOST||'127.0.0.1';
await seedAll(false);
for(const agentId of ['ct','depression-drug'] as const)for(const item of listReports(agentId)){const report=getReport(item.id);if(report?.status==='complete'&&auditReport(report).length)markReportStatus(report.id,'needs_review');}
app.listen(port,host,()=>console.log(`Policy & Tech Research Agents · http://${host}:${port}`));
