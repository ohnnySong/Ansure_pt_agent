import * as cheerio from 'cheerio';
import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { AgentId, Market, Source } from '@research/shared';
import { addEvidence, addSource, agentRoot, DATA_ROOT, listSources } from './db.js';
import { ingestUrl, validateOfficialUrl } from './sources.js';

export interface WebSearchResult { title: string; url: string; snippet: string; market: Market }

export function parseBingResults(html: string, market: Market, limit = 3): WebSearchResult[] {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  return $('#b_results li.b_algo').map((_, element) => {
    const link = $(element).find('h2 a').first();
    return { title: link.text().trim(), url: link.attr('href') || '', snippet: $(element).find('.b_caption p').first().text().replace(/\s+/g, ' ').trim(), market };
  }).get().filter(result => {
    if (!result.title || !result.url || seen.has(result.url)) return false;
    try { validateOfficialUrl('ct', result.url); } catch { return false; }
    seen.add(result.url);
    return true;
  }).slice(0, limit);
}

async function searchBing(query: string, market: Market): Promise<WebSearchResult[]> {
  const url = new URL('https://www.bing.com/search');
  const region = market === 'CN' ? 'China' : market === 'US' ? 'United States' : 'Europe European Union';
  url.searchParams.set('q', `${query} ${region}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', 'accept-language': 'en-US,en;q=0.9' } });
  if (!response.ok) throw new Error(`Bing 返回 HTTP ${response.status}`);
  const results = parseBingResults(await response.text(), market);
  if (!results.length) throw new Error('Bing 没有返回可读取的结果');
  return results;
}

async function saveSnippet(agentId: AgentId, result: WebSearchResult, reason: string) {
  if (result.snippet.length < 20) throw new Error(reason);
  const id = `web-${randomUUID()}`, buffer = Buffer.from(JSON.stringify(result, null, 2));
  const hash = createHash('sha256').update(buffer).digest('hex');
  const relative = `${agentId}/snapshots/${id}-${hash.slice(0, 12)}.json`;
  agentRoot(agentId);
  await writeFile(resolve(DATA_ROOT, relative), buffer);
  const source = addSource({ id, agentId, market: result.market, institution: new URL(result.url).hostname, title: result.title, url: result.url, sourceType: 'web-search-snippet', contentHash: hash, snapshotPath: relative, excerpt: result.snippet, status: 'unverified', error: `原网页抓取失败，当前仅保存搜索摘要：${reason}` });
  addEvidence({ id: `ev-${id}`, sourceId: id, agentId, locator: '搜索结果摘要（非网页全文）', excerpt: result.snippet });
  return source;
}

export async function searchAndIngest(agentId: AgentId, question: string, queries: string[], markets: Market[]) {
  const sources: Source[] = [], errors: string[] = [];
  let resultCount = 0;
  const existing = listSources(agentId);
  for (const market of markets) {
    for (const query of queries.slice(0, 3).length ? queries.slice(0, 3) : [question]) {
      let results: WebSearchResult[];
      try { results = await searchBing(query, market); }
      catch (error) { errors.push(`${market}: ${error instanceof Error ? error.message : String(error)}`); continue; }
      resultCount += results.length;
      for (const result of results.slice(0, 2)) {
        try {
          const previous = existing.find(source => source.url === result.url && source.excerpt) || sources.find(source => source.url === result.url);
          const source = previous || await ingestUrl(agentId, { url: result.url, market, institution: new URL(result.url).hostname, title: result.title, sourceType: 'web-search-result', timeoutMs: 20000 });
          if (!sources.some(item => item.id === source.id)) sources.push(source);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          try {
            if (sources.some(source => source.url === result.url)) continue;
            sources.push(await saveSnippet(agentId, result, reason));
          } catch (snippetError) { errors.push(`${result.url}: ${snippetError instanceof Error ? snippetError.message : String(snippetError)}`); }
        }
      }
    }
  }
  return { sources, errors, resultCount };
}
