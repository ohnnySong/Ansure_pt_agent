import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReportContent } from '@research/shared';
import { assertWritingPreservesStructure } from '../src/writing.js';

const content:ReportContent={executiveSummary:[],sections:[],gaps:['长期数据缺失'],document:{schemaVersion:2,format:'临床数据简报',gaps:['长期数据缺失'],blocks:[{id:'h',type:'heading',title:'结果',level:2},{id:'p',type:'paragraph',text:'这可能改善症状。',evidenceIds:['e1'],kind:'fact'},{id:'t',type:'table',columns:['指标','结果'],rows:[[{text:'评分',evidenceIds:['e1']},{text:'3.5 分',evidenceIds:['e1']}]]}]}};

test('writing stages may edit prose without changing evidence',()=>{const next=structuredClone(content);next.document!.blocks[1].text='这可能改善抑郁症状。';assert.doesNotThrow(()=>assertWritingPreservesStructure(content,next,new Set(['e1'])));});
test('writing stages cannot remove or replace citations',()=>{const removed=structuredClone(content);removed.document!.blocks[1].evidenceIds=[];assert.throws(()=>assertWritingPreservesStructure(content,removed),/引用/);const replaced=structuredClone(content);replaced.document!.blocks[1].evidenceIds=['e2'];assert.throws(()=>assertWritingPreservesStructure(content,replaced,new Set(['e1'])),/引用/);});
test('writing stages cannot reorder blocks or reshape tables',()=>{const reordered=structuredClone(content);reordered.document!.blocks.reverse();assert.throws(()=>assertWritingPreservesStructure(content,reordered),/结构/);const reshaped=structuredClone(content);reshaped.document!.blocks[2].rows![0].pop();assert.throws(()=>assertWritingPreservesStructure(content,reshaped),/行列/);});
test('writing stages preserve legacy report structure',()=>{const legacy:ReportContent={executiveSummary:[{text:'事实',evidenceIds:['e1']}],sections:[{id:'s',title:'章节',blocks:[{text:'内容',evidenceIds:['e1']}]}],gaps:[]};const next=structuredClone(legacy);next.sections[0].blocks[0].text='更自然的内容';assert.doesNotThrow(()=>assertWritingPreservesStructure(legacy,next));next.sections=[];assert.throws(()=>assertWritingPreservesStructure(legacy,next),/结构/);});
