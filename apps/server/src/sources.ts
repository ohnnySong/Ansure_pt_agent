import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { resolve, extname } from 'node:path';
import * as cheerio from 'cheerio';
import type { AgentId, Market, Source } from '@research/shared';
import { addEvidence, addSource, agentRoot, DATA_ROOT, getSource } from './db.js';
import type { SeedSource } from './agents.js';

export class SourceAccessError extends Error {}

function isPrivateAddress(raw: string) {
  const hostname = raw.replace(/^\[|\]$/g, '').toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) return true;
  const family = isIP(hostname);
  if (family === 6) return hostname === '::1' || hostname === '::' || hostname.startsWith('fc') || hostname.startsWith('fd') || hostname.startsWith('fe8') || hostname.startsWith('fe9') || hostname.startsWith('fea') || hostname.startsWith('feb');
  if (family !== 4) return false;
  const parts = hostname.split('.').map(Number);
  return parts[0] === 0 || parts[0] === 10 || parts[0] === 127 || (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) || (parts[0] === 169 && parts[1] === 254) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)) || parts[0] >= 224;
}

export function validateOfficialUrl(_agentId: AgentId, raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { throw new SourceAccessError('URL 格式无效'); }
  if (url.protocol !== 'https:') throw new SourceAccessError('仅允许 HTTPS 来源');
  if (url.username || url.password) throw new SourceAccessError('URL 不得包含登录凭据');
  if (isPrivateAddress(url.hostname)) throw new SourceAccessError('不允许访问本机或私有网络地址');
  return url;
}

async function assertPublicDestination(url: URL) {
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return;
  try {
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (!addresses.length || addresses.some(item => isPrivateAddress(item.address))) throw new SourceAccessError('URL 解析到了本机或私有网络地址');
  } catch (error) {
    if (error instanceof SourceAccessError) throw error;
    throw new SourceAccessError(`无法解析来源域名：${error instanceof Error ? error.message : String(error)}`);
  }
}

async function responseBytes(agentId: AgentId, url: URL, attempt = 0, timeoutMs = 90000): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  if (attempt > 4) throw new SourceAccessError('重定向或重试次数过多');
  await assertPublicDestination(url);
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'PolicyTechResearch/0.2 (+local research archiver)', accept: 'text/html,application/json,application/pdf,text/plain,text/csv' } });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const next = response.headers.get('location');
    if (!next) throw new SourceAccessError('重定向缺少地址');
    return responseBytes(agentId, validateOfficialUrl(agentId, new URL(next, url).toString()), attempt + 1, timeoutMs);
  }
  if (response.status === 412 && attempt < 2) {
    await new Promise(resolve => setTimeout(resolve, 900 * (attempt + 1)));
    return responseBytes(agentId, url, attempt + 1, timeoutMs);
  }
  if (!response.ok) throw new SourceAccessError(`来源返回 HTTP ${response.status}`);
  const length = Number(response.headers.get('content-length') || 0);
  if (length > 15_000_000) throw new SourceAccessError('文件超过 15 MB 限制');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > 15_000_000) throw new SourceAccessError('文件超过 15 MB 限制');
  return { buffer, contentType: response.headers.get('content-type') || '', finalUrl: url.toString() };
}

export async function extractText(buffer: Buffer, contentType: string, url: string) {
  if (contentType.includes('pdf') || url.toLowerCase().endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useWorkerFetch: false, isEvalSupported: false } as any).promise;
    let text = '';
    for (let n = 1; n <= Math.min(doc.numPages, 80); n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      text += `\n[Page ${n}]\n` + content.items.map((item: any) => item.str).join(' ');
    }
    return { text: text.trim(), extension: 'pdf', pages: Math.min(doc.numPages, 80) };
  }
  if (contentType.includes('json') || /\.json(?:$|\?)/i.test(url) || url.includes('api.fda.gov') || url.includes('api/v2')) {
    const raw = buffer.toString('utf8');
    try { return { text: JSON.stringify(JSON.parse(raw), null, 2), extension: 'json' }; }
    catch { return { text: raw, extension: 'json' }; }
  }
  const raw = buffer.toString('utf8');
  if (contentType.includes('html') || /\.html?(?:$|\?)/i.test(url)) {
    const $ = cheerio.load(raw);
    $('script,style,noscript,svg,nav,footer').remove();
    return { text: ($('main').text() || $('body').text()).replace(/\s+/g, ' ').trim(), extension: 'html' };
  }
  return { text: raw.replace(/\s+/g, ' ').trim(), extension: extname(url).slice(1).toLowerCase() || 'txt' };
}

export async function ingestSeed(agentId: AgentId, seed: SeedSource) {
  agentRoot(agentId);
  try {
    const url = validateOfficialUrl(agentId, seed.url);
    const { buffer, contentType, finalUrl } = await responseBytes(agentId, url);
    const { text, extension } = await extractText(buffer, contentType, finalUrl);
    if (!text) throw new SourceAccessError('来源未提取到文本');
    for (const check of seed.checks) if (!text.includes(check)) throw new SourceAccessError(`原文缺少预期核验标记：${check}`);
    const hash = createHash('sha256').update(buffer).digest('hex');
    const relative = `${agentId}/snapshots/${seed.id}-${hash.slice(0, 12)}.${extension}`;
    await writeFile(resolve(DATA_ROOT, relative), buffer);
    const source = addSource({ id: seed.id, agentId, market: seed.market, institution: seed.institution, title: seed.title, url: finalUrl, sourceType: seed.sourceType, publishedAt: seed.publishedAt, contentHash: hash, snapshotPath: relative, excerpt: seed.excerpt, status: 'verified' });
    addEvidence({ id: `ev-${seed.id}`, sourceId: source.id, agentId, locator: seed.locator, excerpt: seed.excerpt });
    return source;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return addSource({ id: seed.id, agentId, market: seed.market, institution: seed.institution, title: seed.title, url: seed.url, sourceType: seed.sourceType, publishedAt: seed.publishedAt, contentHash: '', snapshotPath: '', excerpt: seed.excerpt, status: 'unavailable', error: message });
  }
}

export async function ingestUrl(agentId: AgentId, input: { url: string; market: Market; institution: string; title: string; sourceType?: string; publishedAt?: string; timeoutMs?: number }) {
  agentRoot(agentId);
  const id = `src-${randomUUID()}`;
  const url = validateOfficialUrl(agentId, input.url);
  const { buffer, contentType, finalUrl } = await responseBytes(agentId, url, 0, input.timeoutMs);
  const { text, extension } = await extractText(buffer, contentType, finalUrl);
  if (!text) throw new SourceAccessError('来源未提取到文本，无法加入检索');
  const hash = createHash('sha256').update(buffer).digest('hex');
  const relative = `${agentId}/snapshots/${id}-${hash.slice(0, 12)}.${extension}`;
  await writeFile(resolve(DATA_ROOT, relative), buffer);
  const source = addSource({ id, agentId, market: input.market, institution: input.institution, title: input.title, url: finalUrl, sourceType: input.sourceType || 'web-document', publishedAt: input.publishedAt, contentHash: hash, snapshotPath: relative, excerpt: text, status: 'unverified', error: '文本已自动提取并加入检索；完成报告前仍需人工核对来源。' });
  addEvidence({ id: `ev-${id}`, sourceId: source.id, agentId, locator: extension === 'pdf' ? 'PDF 全文（含页码标记）' : '正文（自动提取）', excerpt: text });
  return source;
}

export async function importOfficialFile(agentId: AgentId, input: { buffer: Buffer; filename: string; url?: string; market: Market; institution: string; title: string; publishedAt?: string }) {
  agentRoot(agentId);
  const url = input.url?.trim() ? validateOfficialUrl(agentId, input.url.trim()).toString() : '';
  const id = `src-${randomUUID()}`;
  const hash = createHash('sha256').update(input.buffer).digest('hex');
  const ext = extname(input.filename).slice(1).toLowerCase() || 'bin';
  if (!['pdf', 'html', 'htm', 'csv', 'json', 'txt'].includes(ext)) throw new SourceAccessError('仅支持 PDF、HTML、CSV、JSON、TXT');
  const { text } = await extractText(input.buffer, ext === 'pdf' ? 'application/pdf' : ext === 'json' ? 'application/json' : ['html', 'htm'].includes(ext) ? 'text/html' : 'text/plain', input.filename);
  if (!text) throw new SourceAccessError('文件未提取到文本，无法加入检索；扫描版 PDF 请先进行 OCR');
  const relative = `${agentId}/snapshots/${id}-${hash.slice(0, 12)}.${ext}`;
  await writeFile(resolve(DATA_ROOT, relative), input.buffer);
  const source = addSource({ id, agentId, market: input.market, institution: input.institution, title: input.title, url, sourceType: 'manual-file', publishedAt: input.publishedAt, contentHash: hash, snapshotPath: relative, excerpt: text, status: 'unverified', error: '文本已自动提取并加入检索；完成报告前仍需人工核对来源。' });
  addEvidence({ id: `ev-${id}`, sourceId: id, agentId, locator: ext === 'pdf' ? 'PDF 全文（含页码标记）' : '导入文件全文', excerpt: text });
  return source;
}

export async function readSnapshot(source: Source) {
  if (!source.snapshotPath) throw new SourceAccessError('该来源没有已保存快照');
  const path = resolve(DATA_ROOT, source.snapshotPath);
  if (!path.startsWith(resolve(DATA_ROOT, source.agentId))) throw new SourceAccessError('快照路径越界');
  return readFile(path);
}

export async function checkSource(source: Source) {
  const previous = getSource(source.id);
  if (!source.url) return { changed: false, previous, error: '本地文件没有远程地址，已跳过更新检查' };
  try {
    const fresh = await ingestUrl(source.agentId, { url: source.url, market: source.market, institution: source.institution, title: source.title, sourceType: source.sourceType, publishedAt: source.publishedAt });
    return { changed: fresh.contentHash !== source.contentHash, previous, fresh };
  } catch (error) {
    return { changed: false, previous, error: error instanceof Error ? error.message : String(error) };
  }
}
