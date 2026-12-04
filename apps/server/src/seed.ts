import { addMetric, getReport, getSource, saveReport } from './db.js';
import { AGENT_CONFIG } from './agents.js';
import { ingestSeed } from './sources.js';
import type { AgentId, ReportContent } from '@research/shared';
import { reportIsPublishable } from './audit.js';

const b=(text:string,evidenceIds:string[],kind:'fact'|'interpretation'|'gap'='fact')=>({text,evidenceIds,kind});
function ctContent():ReportContent{return{
 executiveSummary:[
  b('中国医疗器械条例明确了第二、第三类医疗器械的产品注册管理路径；本报告据此梳理 CT 设备进入中国市场的监管基础，不将通用条例等同于具体产品获批。',['ev-ct-cn-mdr']),
  b('美国 openFDA 的 510(k) 记录显示，NAEOTOM Alpha 系列已有可核查的实质等同性决定；K211591 文件进一步提供了设备结构和探测器技术描述。记录可用于建立产品与监管时间线，但不代表临床优越性。',['ev-ct-us-openfda','ev-ct-us-k211591']),
  b('光子计数 CT 是本次技术赛道的重点观察方向；现阶段证据更支持监管进展梳理，尚不足以推导市场规模或商业收益。',['ev-ct-us-openfda'],'interpretation')
 ],sections:[
  {id:'policy',title:'中美欧政策与监管路径',blocks:[b('中国将第二类、第三类医疗器械纳入产品注册管理，具体 CT 产品仍需逐项核对分类与注册记录。',['ev-ct-cn-mdr']),b('美国样本采用 FDA 510(k) 数据库；实质等同性决定应与决定日期、申请人和产品名称一起阅读。',['ev-ct-us-openfda']),b('欧盟委员会说明其医疗器械法律框架已经修订。具体 CT 产品的欧盟合规状态仍需逐项保存公告机构与制造商资料，不能由框架页面推定。',['ev-ct-eu-framework'])]},
  {id:'timeline',title:'可追溯的监管时间线',blocks:[b('以下条目直接取自 openFDA 返回字段，保留原始决定编号和日期。',['ev-ct-us-openfda'])],metricIds:['ct-k211591','ct-k220814']},
  {id:'key-tech',title:'影响系统与产业格局的关键技术点',blocks:[b('FDA 的 K211591 文件将 NAEOTOM Alpha 描述为双源 CT，采用基于 CdTe 的光子计数探测器，并说明重建算法使用光子计数数据；文件还列出连续旋转管球—探测器系统与迭代重建。这些描述仅适用于该申报材料。',['ev-ct-us-k211591']),b('PubMed 收录的综述将光子计数探测器描述为 CT 的新技术，并提及其能量分辨数据、空间分辨率、电子噪声和组织对比度特征。投资研究仍需追踪探测器材料、计数电子学、数据吞吐、校准和重建链路。',['ev-ct-tech-review'],'fact')],media:'ct-principle'},
  {id:'workflow',title:'CT 设备 3D 工作流程',blocks:[b('交互模型按患者定位、机架旋转、投影采集、图像重建和输出五个阶段展示通用 CT 流程。模型参考 K211591 的连续旋转采集与重建描述，但不复刻任何厂商工程结构。',['ev-ct-us-k211591'],'interpretation')],media:'ct-scene'},
  {id:'market',title:'市场与产业链',blocks:[b('现有资料支持从产品注册、技术路线和临床价值继续追踪市场采用，产业链分析重点覆盖核心部件、整机产品、临床场景与采购支付。企业收入和市场份额需要另行补充可靠资料。',['ev-ct-cn-mdr','ev-ct-tech-review'],'interpretation')]},
  {id:'investment',title:'投资学习要点',blocks:[b('投资研究可重点跟踪具体产品注册进展、核心部件能力、临床采用和商业化指标；技术参数本身不能替代竞争壁垒与经营验证。',['ev-ct-us-k211591','ev-ct-tech-review'],'interpretation')]},
  {id:'gaps',title:'证据缺口与下一步',blocks:[b('中国具体 CT 注册证、欧盟具体设备合规记录、企业收入与市场份额尚未进入本次证据集，因此不展示相关数字。',['ev-ct-cn-mdr','ev-ct-eu-framework'],'gap')]}
 ],gaps:['尚未系统导入其他厂商标准、专利、论文与工程技术资料。','未接入商业市场数据库，不生成市场规模或份额。','媒体为通用原理示意，不是工程仿真。']};
}
function drugContent():ReportContent{return{
 executiveSummary:[
  b('FDA 的 Drugs@FDA 记录显示，NDA 211243 对应 SPRAVATO，活性成分列为 esketamine hydrochloride，并列有原始批准记录。',['ev-drug-us-fda-spravato']),
  b('EMA 的 EPAR 显示 Spravato 在欧盟具有上市许可，并公开了治疗抵抗性抑郁症研究摘要；这些证据用于监管、临床与投资价值的进一步分析。',['ev-drug-eu-ema-spravato']),
  b('美国、欧盟对同一药物的公开材料具有不同结构和粒度；中国部分以药品管理法和上市许可持有人制度作为监管基础，具体药物状态必须另行核验。',['ev-drug-us-fda-spravato','ev-drug-eu-ema-spravato','ev-drug-cn-nmpa'],'interpretation')
 ],sections:[
  {id:'policy',title:'中美欧监管证据边界',blocks:[b('中国药品管理法规定药品上市许可持有人制度，并明确其对药品全生命周期安全性、有效性和质量可控性的责任；具体药物批准状态仍需逐项核验。',['ev-drug-cn-nmpa']),b('美国条目以 Drugs@FDA 申请记录为证据，保留申请编号、药品名称、活性成分与原始批准日期。',['ev-drug-us-fda-spravato']),b('欧盟条目以 EMA 的 EPAR 为证据，上市许可日期和临床摘要分别保留原文定位。',['ev-drug-eu-ema-spravato'])]},
  {id:'clinical',title:'EMA 公开研究摘要中的数字',blocks:[b('下列数字仅复述 EMA 页面中的研究摘要，不跨试验比较，也不转换成其他药物的疗效预期。',['ev-drug-eu-ema-spravato'])],metricIds:['drug-ema-n','drug-ema-effect','drug-ema-relapse','drug-ema-placebo']},
  {id:'mechanism',title:'机制与研发路线',blocks:[b('EMA 将 esketamine 描述为作用于 NMDA 受体的抗抑郁活性成分。机制标签应与获批适应证、临床结果和监管状态分别存储。',['ev-drug-eu-ema-spravato']),b('研发管线应逐项关联官方登记号、招募状态、临床终点和更新时间；登记状态本身不构成疗效证据。',['ev-drug-us-trials'],'interpretation')]},
  {id:'pipeline',title:'官方临床登记快照',blocks:[b('示范数据保存了 ClinicalTrials.gov 查询返回的三条研究记录及状态；列表不是完整管线，状态可能在后续更新。',['ev-drug-us-trials'])]},
  {id:'market',title:'市场与竞争观察',blocks:[b('市场分析应结合目标适应症、获批产品、临床价值、支付条件和竞争管线展开。当前示范资料用于建立研究框架，具体规模和份额需补充可靠行业与公司资料。',['ev-drug-eu-ema-spravato','ev-drug-us-trials'],'interpretation')]},
  {id:'investment',title:'投资学习要点',blocks:[b('投资研究可跟踪临床数据、监管进展、商业化采用、竞争格局和后续管线催化剂，并用相应原始资料验证关键判断。',['ev-drug-eu-ema-spravato','ev-drug-us-trials'],'interpretation')]},
  {id:'gaps',title:'证据缺口与下一步',blocks:[b('尚未逐条导入中国具体药物获批记录、欧盟 CTIS 管线、企业财报与经营数据，相关字段留空。',['ev-drug-cn-nmpa','ev-drug-us-trials'],'gap')]}
 ],gaps:['药品管理法的通用制度不能替代具体药品批准文件。','ClinicalTrials.gov 三条样本不是完整抑郁症药物管线。','投资判断仍需结合企业估值、商业化与竞争资料。']};
}
export async function seedAgent(agentId:AgentId,force=false){
 for(const seed of AGENT_CONFIG[agentId].sources){if(force||!getSource(seed.id)||getSource(seed.id)?.status!=='verified')await ingestSeed(agentId,seed);}
 if(agentId==='ct'&&getSource('ct-us-openfda')?.status==='verified'){
  addMetric({id:'ct-k211591',evidenceId:'ev-ct-us-openfda',agentId,label:'NAEOTOM Alpha, Scan&GO · K211591 决定日期',rawValue:'2021-09-30',unit:'ISO 日期',displayValue:'2021-09-30',market:'US',period:'510(k) 决定日期',formula:'openFDA results[].decision_date；无换算'});
  addMetric({id:'ct-k220814',evidenceId:'ev-ct-us-openfda',agentId,label:'NAEOTOM Alpha, Scan&GO Software · K220814 决定日期',rawValue:'2022-07-12',unit:'ISO 日期',displayValue:'2022-07-12',market:'US',period:'510(k) 决定日期',formula:'openFDA results[].decision_date；无换算'});
 }
 if(agentId==='depression-drug'&&getSource('drug-eu-ema-spravato')?.status==='verified'){
  const base={evidenceId:'ev-drug-eu-ema-spravato',agentId,market:'EU' as const,formula:'EMA EPAR 原文转录；无换算'};
  addMetric({...base,id:'drug-ema-n',label:'EMA 摘要所述研究覆盖患者',rawValue:'around 1,800',unit:'人（约数）',displayValue:'约 1,800 人',period:'EMA 页面所述多项研究'});
  addMetric({...base,id:'drug-ema-effect',label:'4 周研究 MADRS 相对安慰剂改善差值',rawValue:'3.5',unit:'MADRS 分',displayValue:'3.5 分',period:'4 周'});
  addMetric({...base,id:'drug-ema-relapse',label:'长期研究 Spravato 组复发比例',rawValue:'27',unit:'%',displayValue:'27%',period:'EMA 页面所述第四项长期研究'});
  addMetric({...base,id:'drug-ema-placebo',label:'长期研究安慰剂组复发比例',rawValue:'45',unit:'%',displayValue:'45%',period:'同一长期研究'});
 }
 const existing=getReport(agentId==='ct'?'demo-ct':'demo-depression');if(existing)return existing;
 const content=agentId==='ct'?ctContent():drugContent();
 const title=agentId==='ct'?'中美欧 CT 设备政策与光子计数 CT 技术赛道研究':'中美欧抑郁症药物监管政策与创新机制管线研究';
 let report=saveReport({id:agentId==='ct'?'demo-ct':'demo-depression',agentId,title,question:title,status:'needs_review',asOf:new Date().toISOString().slice(0,10),content,sourceIds:AGENT_CONFIG[agentId].sources.map(s=>s.id)});
 report=saveReport({...report,sourceIds:AGENT_CONFIG[agentId].sources.map(s=>s.id),status:reportIsPublishable(report)?'complete':'needs_review'});
 return report;
}
export async function seedAll(force=false){return{ct:await seedAgent('ct',force),drug:await seedAgent('depression-drug',force)};}
