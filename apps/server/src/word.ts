import {
  AlignmentType, Bookmark, BorderStyle, Document, ExternalHyperlink, Footer, HeadingLevel, ImageRun,
  InternalHyperlink, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell,
  TableRow, TextRun, WidthType
} from 'docx';
import { readFile, unlink } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { isAgentId, type Report, type ReportBlock, type ReportDocumentBlock, type ReportSection } from '@research/shared';
import { agentRoot } from './db.js';
import { buildReferences, type Reference } from './exporters.js';
import { getAgentSystemPrompt } from './secrets.js';

export interface WordStyle {
  marginVerticalCm: number;
  marginHorizontalCm: number;
  eastAsiaFont: string;
  latinFont: string;
  bodySize: number;
  lineSpacing: number;
  bodyAfter: number;
  titleSize: number;
  titleAfter: number;
  headingSize: number;
  headingBefore: number;
  headingAfter: number;
  heading2Size: number;
  heading2Before: number;
  heading2After: number;
  accent: string;
}

const DEFAULT_WORD_STYLE: WordStyle = {
  marginVerticalCm: 2.54, marginHorizontalCm: 3.17, eastAsiaFont: '楷体', latinFont: 'Times New Roman',
  bodySize: 10.5, lineSpacing: 1.5, bodyAfter: 6, titleSize: 16, titleAfter: 12,
  headingSize: 14, headingBefore: 12, headingAfter: 8, heading2Size: 12, heading2Before: 10,
  heading2After: 6, accent: '0070C0'
};

function numberAfter(prompt: string, pattern: RegExp, fallback: number) {
  const match = prompt.match(pattern);
  const value = match ? Number(match[1]) : NaN;
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function wordStyleFromPrompt(prompt: string): WordStyle {
  const fonts = prompt.match(/中文\s*([^，。\n]+)，英文\s*([A-Za-z][A-Za-z ]*)/);
  const accent = prompt.match(/重点提示：蓝色\s*#?([0-9a-fA-F]{6})/);
  return {
    marginVerticalCm: numberAfter(prompt, /上下页边距\s*(\d+(?:\.\d+)?)\s*cm/, DEFAULT_WORD_STYLE.marginVerticalCm),
    marginHorizontalCm: numberAfter(prompt, /左右页边距\s*(\d+(?:\.\d+)?)\s*cm/, DEFAULT_WORD_STYLE.marginHorizontalCm),
    eastAsiaFont: fonts?.[1].trim() || DEFAULT_WORD_STYLE.eastAsiaFont,
    latinFont: fonts?.[2].trim() || DEFAULT_WORD_STYLE.latinFont,
    bodySize: numberAfter(prompt, /正文：\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.bodySize),
    lineSpacing: numberAfter(prompt, /正文：[^\n]*?(\d+(?:\.\d+)?)\s*倍行距/, DEFAULT_WORD_STYLE.lineSpacing),
    bodyAfter: numberAfter(prompt, /正文：[^\n]*?段后\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.bodyAfter),
    titleSize: numberAfter(prompt, /主标题：\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.titleSize),
    titleAfter: numberAfter(prompt, /主标题：[^\n]*?段后\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.titleAfter),
    headingSize: numberAfter(prompt, /一级标题：\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.headingSize),
    headingBefore: numberAfter(prompt, /一级标题：[^\n]*?段前\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.headingBefore),
    headingAfter: numberAfter(prompt, /一级标题：[^\n]*?段后\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.headingAfter),
    heading2Size: numberAfter(prompt, /二级标题：\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.heading2Size),
    heading2Before: numberAfter(prompt, /二级标题：[^\n]*?段前\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.heading2Before),
    heading2After: numberAfter(prompt, /二级标题：[^\n]*?段后\s*(\d+(?:\.\d+)?)\s*磅/, DEFAULT_WORD_STYLE.heading2After),
    accent: accent?.[1].toUpperCase() || DEFAULT_WORD_STYLE.accent
  };
}

const halfPoints = (points: number) => Math.round(points * 2);
const twips = (points: number) => Math.round(points * 20);
const cmToTwips = (cm: number) => Math.round(cm / 2.54 * 1440);
const fonts = (style: WordStyle) => ({ ascii: style.latinFont, hAnsi: style.latinFont, eastAsia: style.eastAsiaFont });
const bodyParagraph = (style: WordStyle) => ({ spacing: { line: Math.round(style.lineSpacing * 240), after: twips(style.bodyAfter) } });

function citationRuns(ids: string[] = [], byEvidence: Map<string, Reference>, style: WordStyle) {
  return ids.map(id => byEvidence.get(id)).filter((reference): reference is Reference => Boolean(reference)).map(reference => new InternalHyperlink({
    anchor: `ref-${reference.number}`,
    children: [new TextRun({ text: `[${reference.number}]`, superScript: true, size: halfPoints(style.bodySize), color: style.accent, font: fonts(style) })]
  }));
}

function contentRuns(text: string, ids: string[] | undefined, byEvidence: Map<string, Reference>, style: WordStyle, options: { bold?: boolean; color?: string } = {}) {
  let value = text.replace(/\r?\n/g, ' ');
  for (const [id, reference] of byEvidence) value = value.replaceAll(id, `[${reference.number}]`);
  const runs: Array<TextRun | InternalHyperlink> = [new TextRun({ text: value, size: halfPoints(style.bodySize), font: fonts(style), ...options })];
  const citations = citationRuns(ids, byEvidence, style);
  if (citations.length) runs.push(new TextRun({ text: ' ', size: halfPoints(style.bodySize) }), ...citations);
  return runs;
}

function heading(text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel] = HeadingLevel.HEADING_1) {
  return new Paragraph({ heading: level, children: [new TextRun(text)], keepNext: true });
}

function paragraph(block: ReportBlock, byEvidence: Map<string, Reference>, style: WordStyle, callout = false) {
  return new Paragraph({
    ...bodyParagraph(style),
    children: contentRuns(block.text, block.evidenceIds, byEvidence, style, callout ? { bold: true, color: style.accent } : {})
  });
}

function table(columns: string[], rows: ReportBlock[][], byEvidence: Map<string, Reference>, style: WordStyle) {
  const tableWidth = 11906 - cmToTwips(style.marginHorizontalCm) * 2;
  const widths = columns.map((_, index) => index === columns.length - 1 ? tableWidth - Math.floor(tableWidth / columns.length) * (columns.length - 1) : Math.floor(tableWidth / columns.length));
  const cell = (text: string, ids: string[], column: number, header = false) => new TableCell({
    width: { size: widths[column], type: WidthType.DXA },
    shading: header ? { type: ShadingType.CLEAR, fill: 'EAF2F8', color: 'auto' } : undefined,
    margins: { top: 100, bottom: 100, left: 120, right: 120 },
    children: [new Paragraph({ spacing: { line: Math.round(style.lineSpacing * 240), after: 0 }, children: contentRuns(text, ids, byEvidence, style, header ? { bold: true } : {}) })]
  });
  return new Table({
    columnWidths: widths,
    width: { size: tableWidth, type: WidthType.DXA },
    borders: {
      top: { style: BorderStyle.SINGLE, color: 'B8C4CE', size: 4 },
      bottom: { style: BorderStyle.SINGLE, color: 'B8C4CE', size: 4 },
      left: { style: BorderStyle.SINGLE, color: 'B8C4CE', size: 4 },
      right: { style: BorderStyle.SINGLE, color: 'B8C4CE', size: 4 },
      insideHorizontal: { style: BorderStyle.SINGLE, color: 'B8C4CE', size: 4 },
      insideVertical: { style: BorderStyle.SINGLE, color: 'B8C4CE', size: 4 }
    },
    rows: [
      new TableRow({ tableHeader: true, children: columns.map((column, index) => cell(column, [], index, true)) }),
      ...rows.map(row => new TableRow({ children: row.map((entry, index) => cell(entry.text, entry.evidenceIds, index)) }))
    ]
  });
}

function imageDimensions(data: Buffer, type: 'png' | 'jpg') {
  if (type === 'png' && data.length >= 24) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (type === 'jpg') {
    let offset = 2;
    while (offset + 9 < data.length) {
      if (data[offset] !== 0xff) { offset++; continue; }
      const marker = data[offset + 1], length = data.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) return { width: data.readUInt16BE(offset + 7), height: data.readUInt16BE(offset + 5) };
      offset += 2 + length;
    }
  }
  return { width: 600, height: 338 };
}

async function convertWebp(agentId: Report['agentId'], path: string) {
  if (process.platform !== 'darwin') throw new Error('当前系统无法转换历史 WebP 图片');
  const output = resolve(agentRoot(agentId), 'exports', `.word-image-${randomUUID()}.png`);
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn('sips', ['-s', 'format', 'png', path, '--out', output], { stdio: 'ignore' });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolvePromise() : reject(new Error(`WebP 转换失败（${code}）`)));
  });
  try { return { data: await readFile(output), type: 'png' as const }; }
  finally { await unlink(output).catch(() => undefined); }
}

async function media(report: Report, kind: ReportSection['media'], assetUrl: string | undefined, alt: string | undefined, style: WordStyle): Promise<Paragraph[]> {
  if (kind === 'ct-scene' || kind === 'ct-principle') return [new Paragraph({ ...bodyParagraph(style), children: [new TextRun({ text: '通用 CT 原理示意：患者定位 → 旋转扫描 → 投影采集 → 图像重建 → 输出。', bold: true, color: style.accent, size: halfPoints(style.bodySize), font: fonts(style) })] })];
  if (kind !== 'generated-image' || !assetUrl) return [];
  const match = assetUrl.match(/^\/api\/agents\/([^/]+)\/media\/([^/]+)$/);
  if (!match || match[1] !== report.agentId || !isAgentId(match[1]) || basename(match[2]) !== match[2]) throw new Error('报告图片地址无效');
  const path = resolve(agentRoot(report.agentId), 'exports', match[2]);
  const extension = match[2].split('.').pop()?.toLowerCase();
  let data: Buffer, type: 'png' | 'jpg';
  if (extension === 'webp') ({ data, type } = await convertWebp(report.agentId, path));
  else if (extension === 'png' || extension === 'jpg' || extension === 'jpeg') { data = await readFile(path); type = extension === 'png' ? 'png' : 'jpg'; }
  else throw new Error('不支持的报告图片格式');
  const original = imageDimensions(data, type), width = Math.min(600, original.width), height = Math.round(width * original.height / original.width);
  return [new Paragraph({ alignment: AlignmentType.CENTER, ...bodyParagraph(style), children: [new ImageRun({ type, data, transformation: { width, height }, altText: { name: alt || '研究配图', title: alt || '研究配图', description: alt || '研究配图' } })] })];
}

async function documentChildren(blocks: ReportDocumentBlock[], report: Report, byEvidence: Map<string, Reference>, style: WordStyle) {
  const children: Array<Paragraph | Table> = [];
  for (const block of blocks) {
    if (block.type === 'heading') children.push(heading(block.title || '', block.level === 3 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1));
    if (block.type === 'paragraph' || block.type === 'callout') children.push(paragraph({ text: block.text || '', evidenceIds: block.evidenceIds || [], kind: block.kind }, byEvidence, style, block.type === 'callout'));
    if (block.type === 'list') {
      if (block.title) children.push(heading(block.title, HeadingLevel.HEADING_2));
      for (const item of block.items || []) children.push(new Paragraph({ ...bodyParagraph(style), numbering: { reference: `list-${block.id}`, level: 0 }, children: contentRuns(item.text, item.evidenceIds, byEvidence, style) }));
    }
    if (block.type === 'table') {
      if (block.title) children.push(heading(block.title, HeadingLevel.HEADING_2));
      if (block.columns?.length && block.rows?.length) children.push(table(block.columns, block.rows, byEvidence, style));
    }
    if (block.type === 'media') children.push(...await media(report, block.media, block.assetUrl, block.alt, style));
  }
  return children;
}

async function legacyChildren(report: Report, byEvidence: Map<string, Reference>, style: WordStyle) {
  const children: Array<Paragraph | Table> = [heading('研究摘要')];
  for (const block of report.content.executiveSummary) children.push(paragraph(block, byEvidence, style));
  for (const section of report.content.sections) {
    children.push(heading(section.title));
    for (const block of section.blocks) children.push(paragraph(block, byEvidence, style));
    if (section.metricIds?.length) {
      const rows = section.metricIds.flatMap(id => {
        const metric = report.metrics?.find(item => item.id === id);
        return metric ? [[{ text: metric.label, evidenceIds: [metric.evidenceId] }, { text: `${metric.displayValue}（${metric.rawValue} ${metric.unit}，${metric.period}）`, evidenceIds: [metric.evidenceId] }]] : [];
      });
      if (rows.length) children.push(table(['指标', '数值与口径'], rows, byEvidence, style));
    }
    children.push(...await media(report, section.media, section.assetUrl, section.alt, style));
  }
  return children;
}

function referenceParagraph(reference: Reference, report: Report, style: WordStyle) {
  const source = reference.source;
  const locators = reference.evidenceIds.map(id => report.evidence?.find(item => item.id === id)?.locator).filter(Boolean).join('；');
  const children: Array<TextRun | ExternalHyperlink> = [new TextRun({ text: `${reference.number}. ${source.institution}：《${source.title}》${source.publishedAt ? `，${source.publishedAt}` : ''}。`, size: halfPoints(style.bodySize), font: fonts(style) })];
  if (source.url) children.push(new ExternalHyperlink({ link: source.url, children: [new TextRun({ text: '原始链接', color: style.accent, underline: {}, size: halfPoints(style.bodySize), font: fonts(style) })] }));
  if (locators) children.push(new TextRun({ text: `。定位：${locators}`, size: halfPoints(style.bodySize), font: fonts(style) }));
  return new Paragraph({ ...bodyParagraph(style), children: [new Bookmark({ id: `ref-${reference.number}`, children })] });
}

export async function exportDocx(report: Report) {
  const style = wordStyleFromPrompt(getAgentSystemPrompt(report.agentId));
  const { references, byEvidence } = buildReferences(report);
  const document = report.content.document;
  const children: Array<Paragraph | Table> = [
    new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, children: [new TextRun(report.title)] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: Math.round(style.lineSpacing * 240), after: twips(2) }, children: [new TextRun({ text: `研究主题：${report.title}`, size: halfPoints(style.bodySize), font: fonts(style) })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: Math.round(style.lineSpacing * 240), after: twips(2) }, children: [new TextRun({ text: `数据截止：${report.asOf}　生成日期：${report.updatedAt.slice(0, 10)}　版本：v${report.version}`, size: halfPoints(style.bodySize), font: fonts(style) })] })
  ];
  if (document) {
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: twips(style.titleAfter) }, children: [new TextRun({ text: `报告形式：${document.format}`, size: halfPoints(style.bodySize), font: fonts(style) })] }));
    children.push(...await documentChildren(document.blocks, report, byEvidence, style));
  } else {
    children.push(...await legacyChildren(report, byEvidence, style));
  }
  if (references.length) {
    children.push(heading('资料来源'));
    for (const reference of references) children.push(referenceParagraph(reference, report, style));
  }
  const lists = document?.blocks.filter(block => block.type === 'list') || [];
  const file = new Document({
    creator: 'Policy & Tech Research Agents',
    title: report.title,
    description: report.question,
    styles: {
      default: {
        document: { run: { font: fonts(style), size: halfPoints(style.bodySize), color: '000000' }, paragraph: bodyParagraph(style) },
        title: { run: { font: fonts(style), size: halfPoints(style.titleSize), bold: true, color: '000000' }, paragraph: { spacing: { before: 0, after: twips(style.titleAfter), line: Math.round(style.lineSpacing * 240) }, alignment: AlignmentType.CENTER, keepNext: true } },
        heading1: { run: { font: fonts(style), size: halfPoints(style.headingSize), bold: true, color: '000000' }, paragraph: { spacing: { before: twips(style.headingBefore), after: twips(style.headingAfter), line: Math.round(style.lineSpacing * 240) }, keepNext: true } },
        heading2: { run: { font: fonts(style), size: halfPoints(style.heading2Size), bold: true, color: '000000' }, paragraph: { spacing: { before: twips(style.heading2Before), after: twips(style.heading2After), line: Math.round(style.lineSpacing * 240) }, keepNext: true } }
      }
    },
    numbering: {
      config: lists.map(block => ({
        reference: `list-${block.id}`,
        levels: [{ level: 0, format: block.ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET, text: block.ordered ? '%1.' : '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 420, hanging: 360 } } } }]
      }))
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: cmToTwips(style.marginVerticalCm), bottom: cmToTwips(style.marginVerticalCm), left: cmToTwips(style.marginHorizontalCm), right: cmToTwips(style.marginHorizontalCm), header: 720, footer: 720 }
        }
      },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: '第 ', size: 18, font: fonts(style) }), new TextRun({ children: [PageNumber.CURRENT], size: 18, font: fonts(style) }), new TextRun({ text: ' 页', size: 18, font: fonts(style) })] })] }) },
      children
    }]
  });
  return Packer.toBuffer(file);
}
