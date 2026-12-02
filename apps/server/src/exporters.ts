import { createWriteStream, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { reportTextBlocks, type Report, type ReportDocumentBlock, type Source } from '@research/shared';
import { agentRoot, DATA_ROOT } from './db.js';

const esc = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));
type Reference = { number: number; source: Source; evidenceIds: string[] };
function buildReferences(report: Report) {
  const references: Reference[] = [], byEvidence = new Map<string, Reference>();
  for (const block of reportTextBlocks(report.content)) for (const id of block.evidenceIds) {
    if (byEvidence.has(id)) continue;
    const evidence = report.evidence?.find(item => item.id === id);
    const source = evidence?.source || report.sources?.find(item => item.id === evidence?.sourceId);
    if (!source) continue;
    const duplicate = references.find(reference => (source.contentHash && reference.source.contentHash === source.contentHash) || (reference.source.title === source.title && reference.source.url === source.url));
    if (duplicate) { duplicate.evidenceIds.push(id); byEvidence.set(id, duplicate); continue; }
    const reference = { number: references.length + 1, source, evidenceIds: [id] };
    references.push(reference); byEvidence.set(id, reference);
  }
  return { references, byEvidence };
}
const citeMarkdown = (ids: string[] = [], byEvidence: Map<string, Reference>) => ids.map(id => byEvidence.get(id)).filter(Boolean).map(reference => `[${reference!.number}]`).join(' ');
const mdCell = (value: string) => value.replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
function exportSources(report: Report) {
  const seen = new Set<string>();
  return (report.sources || []).filter(source => {
    const key = source.contentHash || `${source.title}\n${source.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function documentMarkdown(blocks: ReportDocumentBlock[], byEvidence: Map<string, Reference>) {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.type === 'heading') lines.push('', `${'#'.repeat(block.level || 2)} ${block.title || ''}`);
    if ((block.type === 'paragraph' || block.type === 'callout') && block.text) lines.push('', block.type === 'callout' ? `> ${block.text} ${citeMarkdown(block.evidenceIds, byEvidence)}` : `${block.text} ${citeMarkdown(block.evidenceIds, byEvidence)}`);
    if (block.type === 'list') {
      if (block.title) lines.push('', `### ${block.title}`);
      block.items?.forEach((item, index) => lines.push(`${block.ordered ? `${index + 1}.` : '-'} ${item.text} ${citeMarkdown(item.evidenceIds, byEvidence)}`));
    }
    if (block.type === 'table' && block.columns && block.rows) {
      if (block.title) lines.push('', `### ${block.title}`);
      lines.push(`| ${block.columns.map(mdCell).join(' | ')} |`, `| ${block.columns.map(() => '---').join(' | ')} |`);
      for (const row of block.rows) lines.push(`| ${row.map(cell => `${mdCell(cell.text)} ${citeMarkdown(cell.evidenceIds, byEvidence)}`).join(' | ')} |`);
    }
    if (block.type === 'media') lines.push('', block.assetUrl ? `![${block.alt || '研究配图'}](${mediaUrl(block.assetUrl)})` : `[图示：${block.media || 'media'}]`);
  }
  return lines;
}

export function reportMarkdown(report: Report) {
  const document = report.content.document;
  const { references, byEvidence } = buildReferences(report);
  const lines = [`# ${report.title}`, '', `- Agent: ${report.agentId}`, `- 版本: v${report.version}`, `- 数据截止: ${report.asOf}`, `- 状态: ${report.status}`, `- 生成时间: ${report.updatedAt}`];
  if (document) {
    lines.push(`- 报告形式: ${document.format}`, ...documentMarkdown(document.blocks, byEvidence));
    if (document.gaps.length) lines.push('', '## 资料缺口', ...document.gaps.map(gap => `- ${gap}`));
  } else {
    lines.push('', '## 研究摘要', ...report.content.executiveSummary.map(block => `${block.text} ${citeMarkdown(block.evidenceIds, byEvidence)}`));
    for (const section of report.content.sections) {
      lines.push('', `## ${section.title}`, ...section.blocks.map(block => `${block.text} ${citeMarkdown(block.evidenceIds, byEvidence)}`));
      if (section.metricIds?.length) {
        lines.push('', '| 指标 | 展示值 | 原始值 | 单位 | 周期 | 证据 |', '|---|---|---|---|---|---|');
        for (const id of section.metricIds) {
          const metric = report.metrics?.find(item => item.id === id);
          if (metric) lines.push(`| ${metric.label} | ${metric.displayValue} | ${metric.rawValue} | ${metric.unit} | ${metric.period} | ${citeMarkdown([metric.evidenceId], byEvidence)} |`);
        }
      }
    }
    lines.push('', '## 数据缺口', ...report.content.gaps.map(gap => `- ${gap}`));
  }
  if (references.length) {
    lines.push('', '## 资料来源');
    for (const reference of references) {
      const { source } = reference;
      const locators = reference.evidenceIds.map(id => report.evidence?.find(item => item.id === id)?.locator).filter(Boolean).join('；');
      lines.push(`${reference.number}. ${source.institution}：《${source.title}》${source.publishedAt ? `，${source.publishedAt}` : ''}。${source.url ? `[原始链接](${source.url})` : '本地文件'}${locators ? `。定位：${locators}` : ''}`);
    }
  }
  let markdown = lines.join('\n');
  for (const [id, reference] of byEvidence) markdown = markdown.replaceAll(id, `[${reference.number}]`);
  return markdown;
}

function mediaUrl(url: string) { return url.startsWith('/') ? `http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 8787}${url}` : url; }
function staticMedia(kind: string, assetUrl?: string, alt?: string) {
  if (kind === 'generated-image' && assetUrl) return `<figure class="generated-image"><img src="${esc(mediaUrl(assetUrl))}" alt="${esc(alt || '研究配图')}"></figure>`;
  if (kind === 'ct-scene' || kind === 'ct-principle') return `<div class="diagram"><div class="ring"><span>X 射线源</span><i></i><span>探测器</span></div><div class="flow">患者定位 → 旋转扫描 → 投影采集 → 图像重建 → 输出</div><p>通用 CT 原理示意；非厂商工程结构。</p></div>`;
  return '<div class="placeholder">Nano Banana · 待配置 API Key</div>';
}

function documentHtml(blocks: ReportDocumentBlock[], citations: (ids?: string[]) => string) {
  return blocks.map(block => {
    if (block.type === 'heading') return `<h${block.level || 2}>${esc(block.title || '')}</h${block.level || 2}>`;
    if (block.type === 'paragraph') return `<p>${esc(block.text || '')} ${citations(block.evidenceIds)}</p>`;
    if (block.type === 'callout') return `<blockquote>${esc(block.text || '')} ${citations(block.evidenceIds)}</blockquote>`;
    if (block.type === 'list') {
      const tag = block.ordered ? 'ol' : 'ul';
      return `${block.title ? `<h3>${esc(block.title)}</h3>` : ''}<${tag}>${(block.items || []).map(item => `<li>${esc(item.text)} ${citations(item.evidenceIds)}</li>`).join('')}</${tag}>`;
    }
    if (block.type === 'table') return `${block.title ? `<h3>${esc(block.title)}</h3>` : ''}<table><thead><tr>${(block.columns || []).map(column => `<th>${esc(column)}</th>`).join('')}</tr></thead><tbody>${(block.rows || []).map(row => `<tr>${row.map(cell => `<td>${esc(cell.text)} ${citations(cell.evidenceIds)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    if (block.type === 'media') return staticMedia(block.media || 'nano-placeholder', block.assetUrl, block.alt);
    return '';
  }).join('');
}

export function reportHtml(report: Report) {
  const { references, byEvidence } = buildReferences(report);
  const citations = (ids: string[] = []) => ids.map(id => byEvidence.get(id)).filter(Boolean).map(reference => `<sup><a href="#ref-${reference!.number}">[${reference!.number}]</a></sup>`).join(' ');
  const document = report.content.document;
  const body = document ? `<p class="meta">报告形式：${esc(document.format)}</p>${documentHtml(document.blocks, citations)}${document.gaps.length ? `<h2>资料缺口</h2><ul>${document.gaps.map(gap => `<li>${esc(gap)}</li>`).join('')}</ul>` : ''}` : `<h2>研究摘要</h2>${report.content.executiveSummary.map(block => `<p>${esc(block.text)} ${citations(block.evidenceIds)}</p>`).join('')}${report.content.sections.map(section => `<section><h2>${esc(section.title)}</h2>${section.blocks.map(block => `<p>${esc(block.text)} ${citations(block.evidenceIds)}</p>`).join('')}${section.metricIds?.length ? `<table><tr><th>指标</th><th>展示值</th><th>原始值</th><th>证据</th></tr>${section.metricIds.map(id => { const metric = report.metrics?.find(item => item.id === id); return metric ? `<tr><td>${esc(metric.label)}</td><td>${esc(metric.displayValue)}</td><td>${esc(metric.rawValue)} ${esc(metric.unit)}</td><td>${citations([metric.evidenceId])}</td></tr>` : ''; }).join('')}</table>` : ''}${section.media ? staticMedia(section.media, section.assetUrl, section.alt) : ''}</section>`).join('')}<h2>数据缺口</h2><ul>${report.content.gaps.map(gap => `<li>${esc(gap)}</li>`).join('')}</ul>`;
  let html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(report.title)}</title><style>body{font:15px/1.8 system-ui,sans-serif;max-width:880px;margin:48px auto;color:#172321;padding:0 28px}h1{font-size:34px;line-height:1.25}h2{margin-top:40px;border-top:1px solid #ccd6e1;padding-top:20px}h3{font-size:16px}.meta{color:#536577;font-size:12px}a{color:#175dbb}sup{font-size:10px;line-height:0;white-space:nowrap}sup a{text-decoration:none}.references{font-size:12px;line-height:1.7}.references li{padding:8px 0;border-bottom:1px solid #ccd6e1;scroll-margin-top:24px}.ref-institution{font-weight:600}.ref-locator{display:block;color:#536577}blockquote{padding:12px 16px;background:#f0f5fa;border-left:2px solid #175dbb}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccd6e1;padding:8px;text-align:left}.diagram{padding:28px;background:#eef3f8;text-align:center}.ring{width:190px;height:190px;border:20px solid #86a6c6;border-radius:50%;margin:20px auto;display:flex;align-items:center;justify-content:space-between}.ring i{width:80px;height:16px;background:#175dbb}.ring span{font-size:10px}.flow{font-weight:600}.generated-image{margin:20px 0}.generated-image img{display:block;width:100%;height:auto}.placeholder{padding:40px;border:1px dashed #8795a5}.evidence{font-size:12px;word-break:break-word}@media print{body{margin:0}h2{break-after:avoid}table,.diagram{break-inside:avoid}}</style></head><body><h1>${esc(report.title)}</h1><p class="meta">v${report.version} · 数据截止 ${report.asOf} · ${report.status}</p>${body}${references.length ? `<h2>资料来源</h2><ol class="references">${references.map(reference => { const source = reference.source; const locators = reference.evidenceIds.map(id => report.evidence?.find(item => item.id === id)?.locator).filter(Boolean).join('；'); return `<li id="ref-${reference.number}" value="${reference.number}"><span class="ref-institution">${esc(source.institution)}</span><br>${source.url ? `<a href="${esc(source.url)}">${esc(source.title)}</a>` : esc(source.title)}${source.publishedAt ? `<span>，${esc(source.publishedAt)}</span>` : ''}${locators ? `<span class="ref-locator">定位：${esc(locators)}</span>` : ''}</li>`; }).join('')}</ol>` : ''}</body></html>`;
  for (const [id, reference] of byEvidence) html = html.replaceAll(id, `[${reference.number}]`);
  return html;
}

export async function exportPdf(report: Report) {
  const dir = resolve(agentRoot(report.agentId), 'exports');
  const htmlPath = resolve(dir, `${report.id}-v${report.version}.html`);
  const pdfPath = resolve(dir, `${report.id}-v${report.version}.pdf`);
  await import('node:fs/promises').then(fs => fs.writeFile(htmlPath, reportHtml(report)));
  const executable = process.env.CHROME_PATH || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/opt/homebrew/bin/chromium'].find(existsSync);
  if (!executable) throw new Error('未找到 Chrome/Chromium，请配置 CHROME_PATH');
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(executable, ['--headless', '--no-sandbox', '--disable-gpu', `--print-to-pdf=${pdfPath}`, '--no-pdf-header-footer', `file://${htmlPath}`], { stdio: 'ignore' });
    const timer = setTimeout(() => { child.kill(); reject(new Error('PDF 导出超时')); }, 45000);
    child.on('error', reject);
    child.on('exit', code => { clearTimeout(timer); code === 0 ? resolvePromise() : reject(new Error(`Chromium 退出码 ${code}`)); });
  });
  return pdfPath;
}

export async function exportEvidencePack(report: Report) {
  const path = resolve(agentRoot(report.agentId), 'exports', `${report.id}-v${report.version}-evidence.zip`);
  const { ZipArchive } = await import('archiver') as any;
  await new Promise<void>((resolvePromise, reject) => {
    const output = createWriteStream(path);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    output.on('close', () => resolvePromise());
    archive.on('error', reject);
    archive.pipe(output);
    archive.append(reportMarkdown(report), { name: 'report.md' });
    archive.append(JSON.stringify({ report, sources: report.sources, evidence: report.evidence, metrics: report.metrics }, null, 2), { name: 'evidence.json' });
    archive.append('id,label,raw_value,unit,display_value,market,period,evidence_id\n' + (report.metrics || []).map(metric => [metric.id, metric.label, metric.rawValue, metric.unit, metric.displayValue, metric.market, metric.period, metric.evidenceId].map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n'), { name: 'metrics.csv' });
    for (const source of exportSources(report)) if (source.snapshotPath) archive.file(resolve(DATA_ROOT, source.snapshotPath), { name: `snapshots/${source.id}/${source.snapshotPath.split('/').pop()}` });
    archive.finalize().catch(reject);
  });
  return path;
}
