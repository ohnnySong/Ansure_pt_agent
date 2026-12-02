import { execFileSync } from 'node:child_process';
import { configureHttpDispatcher } from '../../../node_modules/@earendil-works/pi-coding-agent/dist/core/http-dispatcher.js';

let automaticProxy = false;

function refreshMacSystemProxy() {
  if (process.platform !== 'darwin' || (process.env.HTTPS_PROXY && !automaticProxy)) return;
  if (process.env.RESEARCH_USE_SYSTEM_PROXY === '0') {
    if (automaticProxy) {
      delete process.env.HTTP_PROXY;
      delete process.env.HTTPS_PROXY;
      automaticProxy = false;
    }
    return;
  }
  try {
    const output = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const enabled = /HTTPSEnable\s*:\s*1/.test(output);
    if (!enabled) {
      if (automaticProxy) {
        delete process.env.HTTP_PROXY;
        delete process.env.HTTPS_PROXY;
        automaticProxy = false;
      }
      return;
    }
    const host = output.match(/HTTPSProxy\s*:\s*([^\s]+)/)?.[1], port = output.match(/HTTPSPort\s*:\s*(\d+)/)?.[1];
    if (!host || !port) return;
    const proxy = `http://${host}:${port}`;
    process.env.HTTP_PROXY = proxy;
    process.env.HTTPS_PROXY = proxy;
    process.env.NO_PROXY ||= '127.0.0.1,localhost';
    automaticProxy = true;
  } catch {
    if (automaticProxy) {
      delete process.env.HTTP_PROXY;
      delete process.env.HTTPS_PROXY;
      automaticProxy = false;
    }
  }
}

export function configureResearchNetwork() {
  refreshMacSystemProxy();
  configureHttpDispatcher();
}
