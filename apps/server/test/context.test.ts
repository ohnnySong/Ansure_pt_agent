import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

test('local context exposes full original evidence without ranking or preselection', async () => {
  await mkdir('test-results', { recursive: true });
  const root = await mkdtemp(resolve('test-results/context-'));
  process.env.RESEARCH_DATA_DIR = root;
  const db = await import('../src/db.js');
  const context = await import('../src/context.js');
  const taskId = randomUUID();
  try {
    for (const market of ['CN', 'EU'] as const) {
      db.addSource({ id: `source-${market}`, agentId: 'ct', market, institution: '测试机构', title: `${market} 原始资料`, url: '', sourceType: 'manual-file', contentHash: market, snapshotPath: '', excerpt: '光子计数完整原文', status: 'verified' });
      db.addEvidence({ id: `evidence-${market}`, sourceId: `source-${market}`, agentId: 'ct', locator: '全文', excerpt: `${market} 光子计数完整原文，保留全部上下文。` });
    }
    const prepared = await context.prepareLocalContext('ct', taskId, ['CN']);
    assert.equal(prepared.items.length, 1);
    assert.equal(prepared.items[0].evidence.id, 'evidence-CN');
    const catalog = await readFile(resolve(root, 'ct', prepared.catalogPath), 'utf8');
    assert.match(catalog, /没有经过相关性评分、切片排序或预选/);
    assert.match(catalog, /evidence-CN\.md/);
    assert.doesNotMatch(catalog, /evidence-EU/);
    const fullText = await readFile(resolve(root, 'ct', 'agent-context', taskId, 'evidence-CN.md'), 'utf8');
    assert.match(fullText, /保留全部上下文/);
    const normalized = context.normalizeContextEvidenceIds(`引用 ${prepared.items[0].evidence.id.slice(0, 14)}`, prepared.items);
    assert.ok(normalized.includes(prepared.items[0].evidence.id));
    const unknownText = '引用 ev-web-unknown';
    assert.doesNotThrow(() => context.normalizeContextEvidenceIds(unknownText, prepared.items));
    assert.equal(context.normalizeContextEvidenceIds(unknownText, prepared.items), unknownText);
    const reportContent = { executiveSummary: [{ text: '引用原文', evidenceIds: ['evidence-CN'] }], sections: [], gaps: [] };
    const resolved = context.resolveContextEvidence(reportContent, 'ct', ['CN'], []);
    assert.equal(resolved[0].evidence.id, 'evidence-CN');
    const unknownContent = { ...reportContent, executiveSummary: [{ text: '未知引用保留原文', evidenceIds: ['missing'] }] };
    assert.doesNotThrow(() => context.resolveContextEvidence(unknownContent, 'ct', ['CN'], []));
    assert.equal(unknownContent.executiveSummary[0].text, '未知引用保留原文');
    assert.deepEqual(unknownContent.executiveSummary[0].evidenceIds, ['missing']);
    const crossMarketContent = { ...reportContent, executiveSummary: [{ text: '跨地区引用保留原文', evidenceIds: ['evidence-EU'] }] };
    let crossMarketResolved: unknown;
    assert.doesNotThrow(() => { crossMarketResolved = context.resolveContextEvidence(crossMarketContent, 'ct', ['CN'], []); });
    assert.deepEqual(crossMarketResolved, []);
    assert.equal(crossMarketContent.executiveSummary[0].text, '跨地区引用保留原文');
    assert.deepEqual(crossMarketContent.executiveSummary[0].evidenceIds, ['evidence-EU']);
    await context.cleanupLocalContext('ct', taskId);
    await assert.rejects(readFile(resolve(root, 'ct', prepared.catalogPath), 'utf8'));
    await assert.rejects(context.cleanupLocalContext('ct', '!!!'), /任务上下文目录无效/);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rmdir('test-results').catch(() => undefined);
  }
});
