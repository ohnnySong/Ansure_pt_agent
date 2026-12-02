export type AgentId = 'ct' | 'depression-drug';
export type Market = 'CN' | 'US' | 'EU' | 'GLOBAL';
export type SourceStatus = 'verified' | 'unverified' | 'unavailable' | 'changed';
export type ReportStatus = 'draft' | 'needs_review' | 'complete';

export interface Source {
  id: string; agentId: AgentId; market: Market; institution: string;
  title: string; url: string; sourceType: string; publishedAt?: string;
  retrievedAt: string; contentHash: string; snapshotPath: string;
  excerpt: string; status: SourceStatus; error?: string;
}
export interface Evidence {
  id: string; sourceId: string; agentId: AgentId; locator: string;
  excerpt: string; createdAt: string; source?: Source;
}
export interface Metric {
  id: string; evidenceId: string; agentId: AgentId; label: string;
  rawValue: string; unit: string; displayValue: string; market: Market;
  period: string; formula?: string; evidence?: Evidence;
}
export interface ReportBlock { text: string; evidenceIds: string[]; kind?: 'fact' | 'interpretation' | 'gap'; }
export interface ReportSection {
  id: string; title: string; blocks: ReportBlock[]; metricIds?: string[];
  media?: 'ct-scene' | 'ct-principle' | 'nano-placeholder' | 'generated-image';
  assetUrl?: string; alt?: string;
}
export interface ReportDocumentBlock {
  id: string;
  type: 'heading' | 'paragraph' | 'list' | 'table' | 'callout' | 'media';
  title?: string; text?: string; level?: 2 | 3;
  kind?: ReportBlock['kind']; evidenceIds?: string[];
  outlineIndex?: number;
  items?: ReportBlock[]; ordered?: boolean;
  columns?: string[]; rows?: ReportBlock[][];
  media?: ReportSection['media'];
  assetUrl?: string; alt?: string;
}
export interface ReportDocument {
  schemaVersion: 2; format: string; blocks: ReportDocumentBlock[]; gaps: string[];
  outline?: string[];
}
export interface ReportContent {
  executiveSummary: ReportBlock[];
  sections: ReportSection[];
  gaps: string[];
  document?: ReportDocument;
}
export function reportTextBlocks(content: ReportContent): ReportBlock[] {
  const legacy = [...content.executiveSummary, ...content.sections.flatMap(section => section.blocks)];
  if (!content.document) return legacy;
  return content.document.blocks.flatMap(block => {
    if (block.type === 'paragraph' || block.type === 'callout') return [{ text: block.text || '', evidenceIds: block.evidenceIds || [], kind: block.kind }];
    if (block.type === 'list') return block.items || [];
    if (block.type === 'table') return (block.rows || []).flat();
    return [];
  });
}
export interface Report {
  id: string; agentId: AgentId; title: string; question: string;
  status: ReportStatus; asOf: string; createdAt: string; updatedAt: string;
  version: number; content: ReportContent; sources?: Source[]; evidence?: Evidence[]; metrics?: Metric[];
  audit?: Array<{ code: string; message: string; location?: string }>;
}
export interface ResearchPlan {
  objective: string; markets: Market[]; steps: string[];
  sourceIds: string[]; output: string;
  format?: string;
  outline?: string[];
  searchQueries?: string[]; webSearch?: boolean; generateImage?: boolean;
  evidenceIds?: string[];
  retrieval?: {
    method: string; candidateCount: number; selectedCount: number;
    items: Array<{ evidenceId: string; sourceId: string; score: number; matchedTerms: string[] }>;
  };
}
export interface ResearchTask {
  id: string; agentId: AgentId; question: string; markets: Market[];
  plan: ResearchPlan; status: 'planned' | 'running' | 'complete' | 'needs_review' | 'failed';
  reportId?: string; error?: string; createdAt: string; updatedAt: string;
}
export interface TaskEvent {
  seq: number; taskId: string; type: string; message: string;
  data?: unknown; createdAt: string;
}
export const AGENTS: Record<AgentId, { name: string; shortName: string; description: string; accent: string }> = {
  ct: { name: 'General Medical Device Research Agent', shortName: '医疗器械', description: '面向任意医疗器械垂类的行业、监管、技术与产品调研', accent: '#2563eb' },
  'depression-drug': { name: 'General Drug Research Agent', shortName: '药物领域', description: '面向任意药物与治疗领域的行业、监管、机制与临床调研', accent: '#0284c7' }
};
export const MARKETS: Record<Market, string> = { CN: '中国', US: '美国', EU: '欧洲', GLOBAL: '通用' };
export function isAgentId(value: string): value is AgentId { return value === 'ct' || value === 'depression-drug'; }
