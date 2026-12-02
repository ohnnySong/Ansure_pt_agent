import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DATA_ROOT } from './db.js';

const KEYCHAIN_SERVICE = 'research-agent-openrouter';
const FALLBACK_KEY_PATH = resolve(DATA_ROOT, '.secrets/openrouter');
const SETTINGS_PATH = resolve(DATA_ROOT, 'workbench-settings.json');
const DEFAULT_SETTINGS = { researchModel: 'openai/gpt-5.4-mini', nanoBananaModel: 'google/gemini-3.1-flash-image' };

export function getWorkbenchSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(readFileSync(SETTINGS_PATH, 'utf8')) }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}

export function saveWorkbenchSettings(input: { researchModel: string; nanoBananaModel: string }) {
  mkdirSync(DATA_ROOT, { recursive: true });
  writeFileSync(SETTINGS_PATH, JSON.stringify(input, null, 2), { mode: 0o600 });
  return input;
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
