import { execFileSync } from 'node:child_process';
import { configureHttpDispatcher } from '../../../node_modules/@earendil-works/pi-coding-agent/dist/core/http-dispatcher.js';

function enableMacSystemProxy() {
  if (process.platform !== 'darwin' || process.env.HTTPS_PROXY || process.env.RESEARCH_USE_SYSTEM_PROXY === '0') return;
  try {
    const output = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    if (!/HTTPSEnable\s*:\s*1/.test(output)) return;
    const host = output.match(/HTTPSProxy\s*:\s*([^\s]+)/)?.[1], port = output.match(/HTTPSPort\s*:\s*(\d+)/)?.[1];
    if (!host || !port) return;
    const proxy = `http://${host}:${port}`;
    process.env.HTTP_PROXY = proxy;
    process.env.HTTPS_PROXY = proxy;
    process.env.NO_PROXY ||= '127.0.0.1,localhost';
  } catch { /* explicit environment configuration remains available */ }
}

export function configureResearchNetwork() {
  enableMacSystemProxy();
  configureHttpDispatcher();
}
