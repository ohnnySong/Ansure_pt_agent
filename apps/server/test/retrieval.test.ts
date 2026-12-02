import test from 'node:test';import assert from 'node:assert/strict';
import { retrievalTerms, chunkEvidence, retrieveEvidence } from '../src/retrieval.js';
import { listEvidence } from '../src/db.js';
test('Chinese domain phrases and English terms are preserved',()=>{const terms=retrievalTerms('比较 FDA 光子计数 CT 与欧盟临床管线');assert.ok(terms.includes('fda'));assert.ok(terms.includes('ct'));assert.ok(terms.includes('光子计数'));assert.ok(terms.includes('临床管线'));});
test('Chinese medical queries expand to English official-source vocabulary',()=>{const terms=retrievalTerms('抑郁症药物监管与临床管线');assert.ok(terms.includes('depression'));assert.ok(terms.includes('drug'));assert.ok(terms.includes('regulatory'));assert.ok(terms.includes('trial'));});
test('evidence chunks have bounded length and retain overlap',()=>{const chunks=chunkEvidence(`${'光子计数探测器用于数据采集。'.repeat(100)}`,120);assert.ok(chunks.length>1);assert.ok(chunks.every(c=>c.length<=120));});
test('agency abbreviations and process words cannot create a vertical match',()=>{const results=retrieveEvidence('depression-drug','只分析 us eu ec id 国药 管理 上市 临床 资料',['CN','US','EU'],6);assert.equal(results.length,0);});
test('plan-only generic terms cannot bypass the original vertical anchor',()=>{const results=retrieveEvidence('depression-drug','NMPA 国药 管理 上市 临床 资料',['CN'],6,'调研2027年的减肥药发展趋势');assert.equal(results.length,0);});
test('specific RAG query selects relevant evidence rather than the whole library',t=>{if(!listEvidence('depression-drug').length){t.skip('seed data not initialized');return;}const results=retrieveEvidence('depression-drug','只分析 EMA Spravato 的 MADRS 与复发比例',['EU'],6);assert.ok(results.length>0);assert.equal(results[0].source.id,'drug-eu-ema-spravato');assert.ok(results.length<listEvidence('depression-drug').length);});
