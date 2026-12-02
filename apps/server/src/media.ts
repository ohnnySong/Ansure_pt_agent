import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { agentRoot } from './db.js';
import { getOpenRouterKey, getWorkbenchSettings } from './secrets.js';
import { configureResearchNetwork } from './network.js';

export interface DiagramRequest { agentId: 'ct' | 'depression-drug'; prompt: string; evidenceIds: string[] }
export interface DiagramResult { assetPath: string; assetUrl: string; provider: string; model: string; mimeType: string; byteLength: number; createdAt: string }
export interface DiagramProvider { readonly name: string; isConfigured(): boolean; generate(request: DiagramRequest): Promise<DiagramResult> }

export class NanoBananaAdapter implements DiagramProvider {
  readonly name = 'nano-banana';
  constructor(private readonly apiKey?: string, private readonly model = process.env.NANO_BANANA_MODEL || getWorkbenchSettings().nanoBananaModel, private readonly fetchImpl: typeof fetch = fetch, private readonly allowKeychain = true) {}
  get modelId() { return process.env.NANO_BANANA_MODEL || getWorkbenchSettings().nanoBananaModel || this.model; }
  private getApiKey() { return this.apiKey || (this.allowKeychain ? getOpenRouterKey() : ''); }
  isConfigured() { return Boolean(this.getApiKey()) && Boolean(this.modelId); }

  async generate(request: DiagramRequest): Promise<DiagramResult> {
    const apiKey = this.getApiKey(), model = this.modelId;
    if (!apiKey || !model) throw new Error('Nano Banana 未配置 OpenRouter API Key 或模型');
    configureResearchNetwork();
    const response = await this.fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(120000),
      headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', 'x-title': 'Policy & Tech Research Agents' },
      body: JSON.stringify({ model, modalities: ['text', 'image'], image_config: { aspect_ratio: '16:9' }, messages: [{ role: 'user', content: request.prompt }] })
    });
    const body = await response.json() as any;
    if (!response.ok) throw new Error(`OpenRouter ${response.status}: ${body.error?.message || '图片生成失败'}`);
    const images = body.choices?.flatMap((choice: any) => choice.message?.images || []) || [];
    const imageUrl = images.map((image: any) => image.imageUrl?.url || image.image_url?.url).find(Boolean);
    if (!imageUrl) throw new Error('Nano Banana 返回中没有可用图片');
    const { buffer, mimeType } = await this.readImage(imageUrl);
    if (!buffer.length) throw new Error('Nano Banana 返回了空图片');
    const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
    const filename = `nano-${randomUUID()}.${extension}`;
    const assetPath = resolve(agentRoot(request.agentId), 'exports', filename);
    await writeFile(assetPath, buffer);
    return { assetPath, assetUrl: `/api/agents/${request.agentId}/media/${filename}`, provider: 'openrouter', model, mimeType, byteLength: buffer.length, createdAt: new Date().toISOString() };
  }

  private async readImage(url: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const data = url.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (data) return { buffer: Buffer.from(data[2], 'base64'), mimeType: data[1] };
    const target = new URL(url);
    if (target.protocol !== 'https:') throw new Error('生成图片只允许 HTTPS 或 data URI');
    const response = await this.fetchImpl(target, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`图片下载失败：HTTP ${response.status}`);
    const mimeType = response.headers.get('content-type')?.split(';')[0] || 'image/png';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) throw new Error(`不支持的图片类型 ${mimeType}`);
    return { buffer: Buffer.from(await response.arrayBuffer()), mimeType };
  }
}

export const nanoBanana = new NanoBananaAdapter();
