import { reportTextBlocks, type Report } from '@research/shared';
import { agentDomainError } from './agents.js';
export interface AuditFinding {code:string;message:string;location?:string;}
export function auditReport(report:Report):AuditFinding[]{
 const findings:AuditFinding[]=[];const domainError=agentDomainError(report.agentId,report.question);if(domainError)findings.push({code:'domain-mismatch',message:domainError});const evidence=new Map((report.evidence||[]).map(e=>[e.id,e]));const metrics=new Map((report.metrics||[]).map(m=>[m.id,m]));
 const blocks=reportTextBlocks(report.content);
 const substantive=blocks.filter(block=>block.kind!=='gap'&&block.text.trim());
 if(!substantive.length)findings.push({code:'empty-report',message:'报告没有实质正文，不能导出'});
 else if(blocks.length>=4&&blocks.length-substantive.length>=3&&substantive.length/blocks.length<0.3)findings.push({code:'gap-dominant',message:'资料缺口占比过高，缺少实质研究正文'});
 for(const block of blocks){if(block.kind==='gap')continue;if(block.text.includes('510(k)')&&/审批|批准|捷径/.test(block.text.replace(/(?:不得|不能|不支持|不应|避免)[^。；]{0,40}(?:审批|批准|捷径)/g,'')))findings.push({code:'regulatory-terminology',message:'510(k) 应表述为 clearance / 实质等同性决定，不写成审批、批准或捷径',location:block.text.slice(0,80)});if(!block.evidenceIds.length)findings.push({code:'missing-citation',message:'事实或解释段落缺少资料引用',location:block.text.slice(0,50)});for(const id of block.evidenceIds){const e=evidence.get(id);if(e&&e.agentId!==report.agentId)findings.push({code:'cross-agent-evidence',message:'资料不属于当前 Agent',location:id});if(!e)findings.push({code:'unknown-evidence',message:`未知证据 ${id}`,location:block.text.slice(0,50)});else if(e.source?.status!=='verified')findings.push({code:'unverified-source',message:`来源 ${e.source?.title||e.sourceId} 尚未核验或不可访问`,location:id});}}
 for(const section of report.content.sections)for(const id of section.metricIds||[]){const metric=metrics.get(id);if(!metric){findings.push({code:'unknown-metric',message:`未知数字 ${id}`,location:section.id});continue;}if(!metric.rawValue||!metric.unit||!metric.period)findings.push({code:'incomplete-metric',message:'数字缺少原始值、单位或统计周期',location:id});if(!evidence.has(metric.evidenceId))findings.push({code:'metric-without-evidence',message:'数字未关联有效资料',location:id});}
 for(const source of report.sources||[]){if(source.agentId!==report.agentId)findings.push({code:'cross-agent-source',message:'来源不属于当前 Agent',location:source.id});}for(const metric of report.metrics||[])if(metric.agentId!==report.agentId)findings.push({code:'cross-agent-metric',message:'数字不属于当前 Agent',location:metric.id});for(const source of report.sources||[])if(source.status!=='verified')findings.push({code:'source-status',message:`${source.title}: ${source.error||source.status}`,location:source.id});
 return findings;
}
export function reportIsPublishable(report:Report){return auditReport(report).length===0;}
