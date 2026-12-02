import test from 'node:test';
import assert from 'node:assert/strict';
import { parseContent } from '../src/research.js';
import { auditReport } from '../src/audit.js';
import { agentDomainError } from '../src/agents.js';
import type { Report } from '@research/shared';

const document={schemaVersion:2,format:'简报',outline:['监管状态','临床数据'],gaps:[],blocks:[{id:'h1',type:'heading',title:'监管',level:2},{id:'p1',type:'paragraph',outlineIndex:1,text:'已获批。',evidenceIds:['e1'],kind:'fact'},{id:'h2',type:'heading',title:'数据',level:2},{id:'t1',type:'table',outlineIndex:2,columns:['指标','结果'],rows:[[{text:'评分',evidenceIds:['e1']},{text:'3.5 分',evidenceIds:['e1']}]]}]};

test('dynamic reports cover every planned outline item with substantive content',()=>{const parsed=parseContent(JSON.stringify({document}));assert.equal(parsed.document?.outline?.length,2);assert.equal(parsed.document?.blocks.length,4);});
test('a planned outline item cannot be satisfied by a heading alone',()=>{const missing=structuredClone(document);missing.blocks=missing.blocks.filter(block=>block.id!=='t1');assert.throws(()=>parseContent(JSON.stringify({document:missing})),/临床数据.*没有实质正文/);});
test('gap-only content does not satisfy an outline item',()=>{const gap=structuredClone(document);gap.blocks[1].kind='gap';assert.throws(()=>parseContent(JSON.stringify({document:gap})),/监管状态.*没有实质正文/);});
test('drug questions cannot run in the device agent and vice versa',()=>{assert.match(agentDomainError('ct','调研2027年的减肥药发展趋势')||'',/药物领域/);assert.match(agentDomainError('depression-drug','调研手术机器人监管路径')||'',/医疗器械/);assert.equal(agentDomainError('ct','调研药物洗脱支架的器械监管'),undefined);});
test('gap-only legacy reports fail the export quality gate',()=>{const report={id:'r',agentId:'ct',title:'空',question:'空',status:'needs_review',asOf:'',createdAt:'',updatedAt:'',version:1,content:{executiveSummary:[],sections:[],gaps:['无资料']}} as Report;assert.ok(auditReport(report).some(f=>f.code==='empty-report'));});

test('historical domain-mismatched reports are blocked from export',()=>{const report={id:'r2',agentId:'ct',title:'减肥药',question:'调研2027年的减肥药发展趋势',status:'needs_review',asOf:'',createdAt:'',updatedAt:'',version:1,content:{executiveSummary:[{text:'内容',evidenceIds:[]}],sections:[],gaps:[]}} as Report;assert.ok(auditReport(report).some(f=>f.code==='domain-mismatch'));});

test('a gaps outline item accepts explicit gap content',()=>{const doc=structuredClone(document);doc.outline[1]='Gaps 与资料缺口';doc.blocks=doc.blocks.filter(block=>!['h2','t1'].includes(block.id));doc.blocks.push({id:'g2',type:'paragraph',outlineIndex:2,text:'长期随访数据缺失。',evidenceIds:[],kind:'gap'});assert.doesNotThrow(()=>parseContent(JSON.stringify({document:doc})));});

test('gap-dominant reports fail while a real gaps section remains valid',()=>{const bad={id:'r3',agentId:'ct',title:'空泛',question:'技术调研',status:'needs_review',asOf:'',createdAt:'',updatedAt:'',version:1,content:{executiveSummary:[{text:'一条事实',evidenceIds:[]}],sections:[],gaps:[],document:{schemaVersion:2,format:'简报',outline:['事实','缺口'],blocks:[{id:'f',type:'paragraph',outlineIndex:1,text:'一条事实',evidenceIds:[],kind:'fact'},{id:'g1',type:'paragraph',outlineIndex:2,text:'缺少一',evidenceIds:[],kind:'gap'},{id:'g2',type:'paragraph',outlineIndex:2,text:'缺少二',evidenceIds:[],kind:'gap'},{id:'g3',type:'paragraph',outlineIndex:2,text:'缺少三',evidenceIds:[],kind:'gap'}],gaps:[]}}} as Report;assert.ok(auditReport(bad).some(f=>f.code==='gap-dominant'));const good=structuredClone(bad);good.content.document!.blocks=good.content.document!.blocks.slice(0,2);assert.equal(auditReport(good).some(f=>f.code==='gap-dominant'),false);});

test('natural Pi output variants are normalized without discarding research content',()=>{const doc={schemaVersion:2,format:'行业简报',outline:['产品'],gaps:[],blocks:[{id:'h',type:'heading',level:1,text:'代表产品'},{id:'l',type:'list',outlineIndex:1,items:['da Vinci 获批','图迈获批'],evidenceIds:['e1']},{id:'t',type:'table',outlineIndex:1,headers:['产品','美国','中国'],rows:[['da Vinci','510(k)','未验证','补充说明']]}]};const parsed=parseContent(JSON.stringify({document:doc}));assert.equal(parsed.document?.blocks[0].title,'代表产品');assert.equal(parsed.document?.blocks[1].items?.[0].text,'da Vinci 获批');assert.equal(parsed.document?.blocks[2].columns?.length,3);assert.match(parsed.document?.blocks[2].rows?.[0][2].text||'',/未验证；补充说明/);});
