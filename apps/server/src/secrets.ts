import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DATA_ROOT } from './db.js';
import type { AgentId } from '@research/shared';
import { DEFAULT_AGENT_PROMPTS } from './prompts.js';

const KEYCHAIN_SERVICE = 'research-agent-openrouter';
const FALLBACK_KEY_PATH = resolve(DATA_ROOT, '.secrets/openrouter');
const DEEPSEEK_KEYCHAIN_SERVICE = 'research-agent-deepseek';
const DEEPSEEK_FALLBACK_KEY_PATH = resolve(DATA_ROOT, '.secrets/deepseek');
const SETTINGS_PATH = resolve(DATA_ROOT, 'workbench-settings.json');
const DEFAULT_SETTINGS = { researchModel: 'openai/gpt-5.4-mini', deepSeekModel: 'deepseek-v4-pro', agentPrompts: DEFAULT_AGENT_PROMPTS };
export type WorkbenchSettings = typeof DEFAULT_SETTINGS;

export function getWorkbenchSettings(): WorkbenchSettings {
  try {
    const saved = JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'));
    return {
      researchModel: typeof saved.researchModel === 'string' && saved.researchModel.trim() ? saved.researchModel : DEFAULT_SETTINGS.researchModel,
      deepSeekModel: saved.deepSeekModel === 'deepseek-flash' ? 'deepseek-flash' : DEFAULT_SETTINGS.deepSeekModel,
      agentPrompts: {
        ct: typeof saved.agentPrompts?.ct === 'string' && saved.agentPrompts.ct.trim() ? saved.agentPrompts.ct : DEFAULT_AGENT_PROMPTS.ct,
        'depression-drug': typeof saved.agentPrompts?.['depression-drug'] === 'string' && saved.agentPrompts['depression-drug'].trim() ? saved.agentPrompts['depression-drug'] : DEFAULT_AGENT_PROMPTS['depression-drug']
      }
    };
  } catch { return { researchModel: DEFAULT_SETTINGS.researchModel, deepSeekModel: DEFAULT_SETTINGS.deepSeekModel, agentPrompts: { ...DEFAULT_AGENT_PROMPTS } }; }
}

export function saveWorkbenchSettings(input: WorkbenchSettings) {
  mkdirSync(DATA_ROOT, { recursive: true });
  writeFileSync(SETTINGS_PATH, JSON.stringify(input, null, 2), { mode: 0o600 });
  return input;
}

export function getAgentSystemPrompt(agentId: AgentId) {
  return getWorkbenchSettings().agentPrompts[agentId];
}

export function resetAgentSystemPrompt(agentId: AgentId) {
  const current = getWorkbenchSettings();
  return saveWorkbenchSettings({ ...current, agentPrompts: { ...current.agentPrompts, [agentId]: DEFAULT_AGENT_PROMPTS[agentId] } });
}

export function getOpenRouterKey() {
  const environment = process.env.OPENROUTER_API_KEY?.trim();
  if (environment) return environment;
  if (process.platform === 'darwin') {
    try {
      const key = execFileSync('security', ['find-generic-password', '-a', 'local', '-s', KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (key) return key;
    } catch { /* use the protected local fallback */ }
  }
  try { return readFileSync(FALLBACK_KEY_PATH, 'utf8').trim(); }
  catch { return ''; }
}

export function saveOpenRouterKey(key: string) {
  if (process.platform === 'darwin') execFileSync('security', ['add-generic-password', '-U', '-a', 'local', '-s', KEYCHAIN_SERVICE, '-w', key], { stdio: 'ignore' });
  else {
    mkdirSync(dirname(FALLBACK_KEY_PATH), { recursive: true, mode: 0o700 });
    writeFileSync(FALLBACK_KEY_PATH, key, { mode: 0o600 });
    chmodSync(FALLBACK_KEY_PATH, 0o600);
  }
  process.env.OPENROUTER_API_KEY = key;
}

export function clearOpenRouterKey() {
  if (process.platform === 'darwin') {
    try { execFileSync('security', ['delete-generic-password', '-a', 'local', '-s', KEYCHAIN_SERVICE], { stdio: 'ignore' }); }
    catch { /* already absent */ }
  }
  if (existsSync(FALLBACK_KEY_PATH)) rmSync(FALLBACK_KEY_PATH);
  delete process.env.OPENROUTER_API_KEY;
}

export function openRouterKeyPreview() {
  const key = getOpenRouterKey();
  return key ? `••••••••${key.slice(-4)}` : '';
}

export function getDeepSeekKey() {
  const environment = process.env.DEEPSEEK_API_KEY?.trim();
  if (environment) return environment;
  if (process.platform === 'darwin') {
    try {
      const key = execFileSync('security', ['find-generic-password', '-a', 'local', '-s', DEEPSEEK_KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (key) return key;
    } catch { /* use the protected local fallback */ }
  }
  try { return readFileSync(DEEPSEEK_FALLBACK_KEY_PATH, 'utf8').trim(); }
  catch { return ''; }
}

export function saveDeepSeekKey(key: string) {
  if (process.platform === 'darwin') execFileSync('security', ['add-generic-password', '-U', '-a', 'local', '-s', DEEPSEEK_KEYCHAIN_SERVICE, '-w', key], { stdio: 'ignore' });
  else {
    mkdirSync(dirname(DEEPSEEK_FALLBACK_KEY_PATH), { recursive: true, mode: 0o700 });
    writeFileSync(DEEPSEEK_FALLBACK_KEY_PATH, key, { mode: 0o600 });
    chmodSync(DEEPSEEK_FALLBACK_KEY_PATH, 0o600);
  }
  process.env.DEEPSEEK_API_KEY = key;
}

export function clearDeepSeekKey() {
  if (process.platform === 'darwin') {
    try { execFileSync('security', ['delete-generic-password', '-a', 'local', '-s', DEEPSEEK_KEYCHAIN_SERVICE], { stdio: 'ignore' }); }
    catch { /* already absent */ }
  }
  if (existsSync(DEEPSEEK_FALLBACK_KEY_PATH)) rmSync(DEEPSEEK_FALLBACK_KEY_PATH);
  delete process.env.DEEPSEEK_API_KEY;
}

export function deepSeekKeyPreview() {
  const key = getDeepSeekKey();
  return key ? `••••••••${key.slice(-4)}` : '';
}
