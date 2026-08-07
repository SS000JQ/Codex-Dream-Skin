'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let sea;
try { sea = require('node:sea'); } catch {}

function resolveAppRoot() {
  if (process.env.CODEX_DASHBOARD_ROOT) return path.resolve(process.env.CODEX_DASHBOARD_ROOT);
  return path.dirname(process.execPath);
}

function loadServerModule(appRoot) {
  if (typeof sea?.getAsset === 'function') {
    const source = sea.getAsset('server-bundle.cjs', 'utf8');
    const modulePath = path.join(appRoot, 'dashboard', 'server-bundle.cjs');
    const serverModule = { exports: {} };
    const compile = new Function('module', 'exports', 'require', '__filename', '__dirname', source);
    compile(serverModule, serverModule.exports, require, modulePath, path.dirname(modulePath));
    return serverModule.exports;
  }
  const bundlePath = path.join(appRoot, 'dashboard', 'server-bundle.cjs');
  if (!fs.existsSync(bundlePath)) throw new Error(`Dashboard server bundle is missing: ${bundlePath}`);
  return require(bundlePath);
}

let dashboard;
let runtimeRoot;
let shuttingDown = false;

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  try { await new Promise(resolve => dashboard?.server?.close(() => resolve())); } catch {}
  if (runtimeRoot) {
    try { fs.rmSync(runtimeRoot, { recursive: true, force: true }); } catch {}
  }
  process.exitCode = code;
}

async function main() {
  const appRoot = resolveAppRoot();
  if (typeof sea?.getAsset !== 'function') {
    throw new Error('The Dashboard server must be started from its packaged SEA executable.');
  }
  runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-dashboard-page-'));
  fs.writeFileSync(path.join(runtimeRoot, 'index.html'), sea.getAsset('index.html', 'utf8'), 'utf8');
  const { listenDashboardServer } = await loadServerModule(appRoot);
  dashboard = await listenDashboardServer({
    port: 0,
    staticRoot: runtimeRoot,
    skillRoot: appRoot,
  });
  process.stdout.write(JSON.stringify({ port: dashboard.port, url: `http://127.0.0.1:${dashboard.port}/` }) + '\n');
  process.once('SIGINT', () => shutdown(0));
  process.once('SIGTERM', () => shutdown(0));
}

main().catch(async error => {
  process.stderr.write(`${error?.message || error}\n`);
  await shutdown(1);
});
