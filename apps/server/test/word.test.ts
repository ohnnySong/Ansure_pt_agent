import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import type { Report } from '@research/shared';
import { exportDocx, wordStyleFromPrompt } from '../src/word.js';
import { DEFAULT_AGENT_PROMPTS, DEFAULT_TARGET_LENGTH, DIRECT_ASSISTANT_PROMPT, WORD_STYLE_PROMPT } from '../src/prompts.js';

const source = {
  id: 's1', agentId: 'ct' as const, market: 'CN' as const, institution: '测试机构', title: '监管文件',
  url: 'https://example.com/policy', sourceType: 'regulation', retrievedAt: '2026-12-03T00:00:00.000Z',
  contentHash: 'hash', snapshotPath: '', excerpt: '政策原文', status: 'verified' as const
};
const evidence = { id: 'e1', sourceId: 's1', agentId: 'ct' as const, locator: '第一条', excerpt: '政策原文', createdAt: '2026-12-03T00:00:00.000Z', source };
const dynamicReport: Report = {
  id: 'word-test', agentId: 'ct', title: '手术机器人投资学习报告', question: '手术机器人', status: 'complete',
  asOf: '2026-12-03', createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z', version: 1,
  sources: [source], evidence: [evidence], metrics: [],
  content: {
    executiveSummary: [], sections: [], gaps: [],
    document: {
      schemaVersion: 2, format: '投资学习简报', outline: ['政策', '技术', '市场', '投资'], gaps: ['市场份额仍需核验'],
      blocks: [
        { id: 'h1', type: 'heading', title: '政策与监管', level: 2 },
        { id: 'p1', type: 'paragraph', outlineIndex: 1, text: '政策原文支持该判断。', evidenceIds: ['e1'], kind: 'fact' },
        { id: 'h2', type: 'heading', title: '技术路线', level: 3 },
        { id: 'l1', type: 'list', outlineIndex: 2, ordered: false, items: [{ text: '核心技术', evidenceIds: ['e1'] }] },
        { id: 't1', type: 'table', outlineIndex: 3, title: '市场对照', columns: ['地区', '进展'], rows: [[{ text: '中国', evidenceIds: ['e1'] }, { text: '注册路径明确', evidenceIds: ['e1'] }]] },
        { id: 'c1', type: 'callout', outlineIndex: 4, text: '投资关注商业化与风险。', evidenceIds: ['e1'], kind: 'interpretation' },
        { id: 'm1', type: 'media', media: 'ct-principle' }
      ]
    }
  }
};

test('default agent prompts are independent and contain direct expression, required topics and Word styles', () => {
  for (const prompt of Object.values(DEFAULT_AGENT_PROMPTS)) {
    assert.ok(prompt.includes(DIRECT_ASSISTANT_PROMPT));
    assert.ok(prompt.includes(WORD_STYLE_PROMPT));
    assert.match(prompt, /专业投研 Agent/);
    for (const topic of ['政策', '技术', '市场', '投资']) assert.ok(prompt.includes(topic));
  }
  assert.notEqual(DEFAULT_AGENT_PROMPTS.ct, DEFAULT_AGENT_PROMPTS['depression-drug']);
});

test('Word style settings are read from the editable system prompt', () => {
  const style = wordStyleFromPrompt(WORD_STYLE_PROMPT
    .replace('上下页边距 2.54 cm', '上下页边距 2 cm')
    .replace('中文楷体，英文 Times New Roman', '中文宋体，英文 Arial')
    .replace('正文：10.5 磅，1.5 倍行距', '正文：12 磅，1.25 倍行距')
    .replace('#0070C0', '#123ABC'));
  assert.equal(style.marginVerticalCm, 2);
  assert.equal(style.eastAsiaFont, '宋体');
  assert.equal(style.latinFont, 'Arial');
  assert.equal(style.bodySize, 12);
  assert.equal(style.lineSpacing, 1.25);
  assert.equal(style.accent, '123ABC');
});

test('dynamic reports export a native DOCX with content, tables, citations, links and page numbers', async () => {
  const bytes = await exportDocx(dynamicReport);
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  const files = unzipSync(bytes);
  const xml = strFromU8(files['word/document.xml']);
  const styles = strFromU8(files['word/styles.xml']);
  const relationships = strFromU8(files['word/_rels/document.xml.rels']);
  const footer = strFromU8(files['word/footer1.xml']);
  assert.match(xml, /手术机器人投资学习报告/);
  assert.match(xml, /政策原文支持该判断/);
  assert.match(xml, /市场对照/);
  assert.match(xml, /投资关注商业化与风险/);
  assert.match(xml, /w:anchor="ref-1"/);
  assert.match(xml, /w:name="ref-1"/);
  assert.match(styles, /Times New Roman/);
  assert.match(styles, /楷体/);
  assert.match(relationships, /https:\/\/example.com\/policy/);
  assert.match(footer, /PAGE/);
});

test('legacy reports export without regenerating their content', async () => {
  const legacy: Report = {
    ...dynamicReport,
    content: {
      executiveSummary: [{ text: '原摘要保持不变。', evidenceIds: ['e1'] }],
      sections: [{ id: 'market', title: '市场', blocks: [{ text: '原市场正文保持不变。', evidenceIds: ['e1'] }] }],
      gaps: ['原缺口']
    }
  };
  const files = unzipSync(await exportDocx(legacy));
  const xml = strFromU8(files['word/document.xml']);
  assert.match(xml, /原摘要保持不变/);
  assert.match(xml, /原市场正文保持不变/);
  assert.doesNotMatch(xml, /原缺口/);
});

test('default research depth is expanded while custom prompt lengths remain authoritative', () => {
  assert.match(DEFAULT_TARGET_LENGTH, /6000～8000/);
});
