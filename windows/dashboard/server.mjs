import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { collectUsageFromSessionDirectory } from "./usage-core.mjs";
import { spawn } from "node:child_process";
let DatabaseSync = null;
const nodeRequire = typeof require === "function" ? require : createRequire(import.meta.url);
try { ({ DatabaseSync } = nodeRequire("node:sqlite")); } catch {}

const moduleUrl = typeof __filename === "string" ? pathToFileURL(__filename).href : import.meta.url;
const here = path.dirname(fileURLToPath(moduleUrl));
const defaultSessionRoot = path.join(process.env.USERPROFILE || process.env.HOME || "", ".codex", "sessions");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };
const stateRoot = path.join(process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || "", "AppData", "Local"), "CodexDreamSkin");
const skillRoot = path.resolve(here, "..");
const defaultConfigPath = path.join(process.env.USERPROFILE || process.env.HOME || "", ".codex", "config.toml");
const defaultAuthPath = path.join(process.env.USERPROFILE || process.env.HOME || "", ".codex", "auth.json");
const defaultCcSwitchDbPath = path.join(process.env.USERPROFILE || process.env.HOME || "", ".cc-switch", "cc-switch.db");
const officialUsageUrl = "https://chatgpt.com/backend-api/wham/usage";
const statusCache = new Map();
const pricingCache = { at: 0, value: null };

function validId(value) { return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value); }
function maskAccountId(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > 8 ? `${text.slice(0, 4)}...${text.slice(-4)}` : "";
}
async function readTextIfExists(file) {
  try { return await fs.readFile(file, "utf8"); } catch { return ""; }
}
function readModelPricing(dbPath = path.join(process.env.USERPROFILE || process.env.HOME || "", ".cc-switch", "cc-switch.db")) {
  const now = Date.now();
  if (pricingCache.value && now - pricingCache.at < 30000) return pricingCache.value;
  const map = new Map();
  let db;
  try {
    // Immutable read-only mode avoids journal writes and never locks the user's database.
    if (!DatabaseSync) return null;
    const uri = `file:${encodeURI(dbPath.replaceAll("\\", "/")).replace(/#/g, "%23")}?mode=ro&immutable=1`;
    db = new DatabaseSync(uri);
    const rows = db.prepare("SELECT model_id, input_cost_per_million, output_cost_per_million, cache_read_cost_per_million, cache_creation_cost_per_million FROM model_pricing").all();
    for (const row of rows) map.set(String(row.model_id), { input: Number(row.input_cost_per_million), output: Number(row.output_cost_per_million), cacheRead: Number(row.cache_read_cost_per_million), cacheCreate: Number(row.cache_creation_cost_per_million) });
    pricingCache.at = now;
    pricingCache.value = map;
    return map;
  } catch {
    return null;
  } finally { try { db?.close(); } catch {} }
}
function parseProviderConfig(text) {
  const modelProvider = text.match(/^\s*model_provider\s*=\s*["']([^"']+)["']/m)?.[1] || "";
  const section = text.match(/^\s*\[model_providers\.([^\]]+)\]/m)?.[1] || modelProvider;
  const sectionStart = section ? text.search(new RegExp(`^\\s*\\[model_providers\\.${section.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\]\\s*$`, "m")) : -1;
  const sectionText = sectionStart >= 0 ? (text.slice(sectionStart).match(/^[\s\S]*?(?=^\s*\[[^\]]+\]|$)/m)?.[0] || text.slice(sectionStart)) : text;
  const baseUrl = sectionText.match(/^\s*base_url\s*=\s*["']([^"']+)["']/m)?.[1] || "";
  const configuredName = sectionText.match(/^\s*(?:name|display_name|label)\s*=\s*["']([^"']+)["']/m)?.[1] || "";
  let host = "";
  try { host = new URL(baseUrl).hostname; } catch {}
  const providerName = configuredName || (section && section !== "custom" ? section : (host ? host.replace(/^www\./, "") : section || "unknown"));
  let origin = "";
  try { origin = baseUrl ? new URL(baseUrl).origin : ""; } catch {}
  return { modelProvider: modelProvider || section || "unknown", providerName, baseUrl: origin };
}
function readCurrentCcSwitchProviderName(baseUrl, { dbPath = defaultCcSwitchDbPath, appType = "codex" } = {}) {
  if (!DatabaseSync || !baseUrl) return "";
  let expectedOrigin;
  try { expectedOrigin = new URL(baseUrl).origin; } catch { return ""; }
  let db;
  try {
    const uri = `file:${encodeURI(dbPath.replaceAll("\\", "/")).replace(/#/g, "%23")}?mode=ro&immutable=1`;
    db = new DatabaseSync(uri);
    const row = db.prepare("SELECT name, settings_config FROM providers WHERE app_type = ? AND is_current = 1 LIMIT 1").get(appType);
    let settingsText = typeof row?.settings_config === "string" ? row.settings_config : "";
    try {
      const parsed = JSON.parse(settingsText);
      if (typeof parsed?.config === "string") settingsText = parsed.config;
    } catch {}
    const configuredUrl = settingsText.match(/^\s*base_url\s*=\s*[\"']([^\"']+)[\"']/m)?.[1] || "";
    let configuredOrigin = "";
    try { configuredOrigin = new URL(configuredUrl).origin; } catch {}
    const name = typeof row?.name === "string" ? row.name.trim() : "";
    return configuredOrigin === expectedOrigin && name ? name : "";
  } catch { return ""; }
  finally { try { db?.close(); } catch {} }
}
async function readAuthStatus(authPath) {
  try {
    const value = JSON.parse(await fs.readFile(authPath, "utf8"));
    const mode = typeof value.auth_mode === "string" ? value.auth_mode : (value.tokens?.access_token ? "chatgpt_oauth" : "unknown");
    const accountId = value.tokens?.account_id || value.account_id || "";
    return { loggedIn: Boolean(value.tokens?.access_token || value.OPENAI_API_KEY), mode, accountId: maskAccountId(accountId), rawAccountId: accountId, accessToken: typeof value.tokens?.access_token === "string" ? value.tokens.access_token : "" };
  } catch { return { loggedIn: false, mode: "unknown", accountId: "" }; }
}
async function readOfficialUsage(authPath, fetchImpl = globalThis.fetch, now = Date.now(), auth = null) {
  const credentials = auth || await readAuthStatus(authPath);
  const token = credentials.accessToken || "";
  const fingerprint = token ? createHash("sha256").update(token).digest("hex") : "none";
  const cacheKey = `${authPath}:${credentials.rawAccountId || ""}:${fingerprint}`;
  const cached = statusCache.get(cacheKey);
  if (cached && now - cached.at < 30000) return cached.value;
  if (!token || typeof fetchImpl !== "function") return cached?.value || { state: "unavailable", reason: "not_authenticated" };
  let timeout;
  try {
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 8000);
    const headers = { authorization: `Bearer ${token}`, accept: "application/json" };
    if (credentials.rawAccountId) headers["ChatGPT-Account-Id"] = credentials.rawAccountId;
    const response = await fetchImpl(officialUsageUrl, { headers, signal: controller.signal });
    if (!response.ok) throw new Error(`http_${response.status}`);
    const payload = await response.json();
    const windows = Array.isArray(payload?.rate_limit?.windows) ? payload.rate_limit.windows : [];
    const primary = windows[0] || payload?.rate_limit?.primary_window || payload?.primary_window;
    const value = { state: "fresh", percentUsed: Number.isFinite(Number(primary?.used_percent)) ? Number(primary.used_percent) : null, resetAt: Number.isFinite(Number(primary?.reset_at)) ? Number(primary.reset_at) : null, windowSeconds: Number.isFinite(Number(primary?.limit_window_seconds)) ? Number(primary.limit_window_seconds) : null };
    statusCache.set(cacheKey, { at: now, value });
    return value;
  } catch (error) {
    return cached ? { ...cached.value, state: "stale" } : { state: "unavailable", reason: error?.name === "AbortError" ? "timeout" : "request_failed" };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
async function readDashboardStatus({ configPath = defaultConfigPath, authPath = defaultAuthPath, ccSwitchDbPath = defaultCcSwitchDbPath, fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const config = parseProviderConfig(await readTextIfExists(configPath));
  const ccSwitchName = readCurrentCcSwitchProviderName(config.baseUrl, { dbPath: ccSwitchDbPath });
  const auth = await readAuthStatus(authPath);
  const official = auth.accessToken && auth.mode !== "api_key" ? await readOfficialUsage(authPath, fetchImpl, now, auth) : { state: "unavailable", reason: "oauth_not_detected" };
  return { provider: { id: config.modelProvider, name: ccSwitchName || config.providerName, baseUrl: config.baseUrl }, auth: { loggedIn: auth.loggedIn, mode: auth.mode, accountId: auth.accountId }, official, thirdParty: { state: config.modelProvider === "openai" ? "not_active" : "balance_query_disabled", balance: null, currency: null }, readOnly: true, refreshedAt: new Date(now).toISOString() };
}
async function readThemeCatalog(themeRoot = stateRoot) {
  const root = path.join(themeRoot, "themes");
  const active = path.join(themeRoot, "active-theme", "theme.json");
  let activeId = null;
  try { activeId = JSON.parse(await fs.readFile(active, "utf8")).id; } catch {}
  const themes = [];
  let entries = [];
  try { entries = await fs.readdir(root, { withFileTypes: true }); } catch {}
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    try {
      const value = JSON.parse(await fs.readFile(path.join(root, entry.name, "theme.json"), "utf8"));
      if (!validId(value.id)) continue;
      const name = typeof value.name === "string" && value.name.length > 0 && value.name.length <= 120 ? value.name : value.id;
      themes.push({ id: value.id, name, active: value.id === activeId, available: true, accent: value.colors?.accent || value.palette?.accent || null });
    } catch {}
  }
  return { activeThemeId: activeId, themes: themes.sort((a, b) => a.id.localeCompare(b.id)) };
}
function switchTheme(themeId, themeRoot = stateRoot, themeRootSkill = skillRoot) {
  return new Promise((resolve, reject) => {
    if (!validId(themeId)) return reject(new Error("invalid_theme_id"));
    const script = path.join(themeRootSkill, "scripts", "theme-switch-windows.ps1");
    const parameters = { ThemeId: themeId, StateRoot: themeRoot, SkillRoot: themeRootSkill };
    const command = Buffer.from(`& { $ErrorActionPreference = 'Stop'; $u=[System.Text.UTF8Encoding]::new($false); [Console]::InputEncoding=$u; [Console]::OutputEncoding=$u; $OutputEncoding=$u; $p=$u.GetString([Convert]::FromBase64String($env:CODEX_DASH_SCRIPT)); $j=$u.GetString([Convert]::FromBase64String($env:CODEX_DASH_PARAMS)) | ConvertFrom-Json; & $p -ThemeId $j.ThemeId -StateRoot $j.StateRoot -SkillRoot $j.SkillRoot }`, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", command], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CODEX_DASH_SCRIPT: Buffer.from(script).toString("base64"), CODEX_DASH_PARAMS: Buffer.from(JSON.stringify(parameters)).toString("base64") } });
    let stdout = ""; let stderr = ""; child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8"); child.stdout.on("data", chunk => { if (stdout.length < 65536) stdout += chunk; }); child.stderr.on("data", chunk => { if (stderr.length < 8192) stderr += chunk; });
    child.once("error", reject); child.once("close", code => { if (code !== 0) reject(new Error(`theme_switch_failed_${code}`)); else { try { const result = JSON.parse(stdout.trim()); if (result.ok !== true || result.themeId !== themeId) throw new Error("invalid_theme_result"); resolve(result); } catch { reject(new Error("invalid_theme_result")); } } });
  });
}

export function createDashboardServer({ sessionRoot = defaultSessionRoot, staticRoot = here, stateRoot: configuredStateRoot = stateRoot, skillRoot: configuredSkillRoot = skillRoot, configPath = defaultConfigPath, authPath = defaultAuthPath, ccSwitchDbPath = defaultCcSwitchDbPath, fetchImpl = globalThis.fetch, timeZone = "Asia/Shanghai", now = () => new Date() } = {}) {
  const safeRoot = path.resolve(staticRoot);
  const themeStateRoot = path.resolve(configuredStateRoot);
  const themeSkillRoot = path.resolve(configuredSkillRoot);
  const usageOptions = { now: now(), timeZone, days: 7, hours: 24 };
  const json = (response, status, body) => { response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); response.end(JSON.stringify(body)); };
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      if (request.method === "POST" && url.pathname === "/api/themes/switch") {
        let body = "";
        request.on("data", (chunk) => { if (body.length < 4096) body += chunk; });
        request.on("end", async () => {
          try { const data = JSON.parse(body); json(response, 200, await switchTheme(data?.themeId, themeStateRoot, themeSkillRoot)); }
          catch { json(response, 400, { error: "theme_switch_failed" }); }
        });
        return;
      }
      if (request.method !== "GET") return json(response, 405, { error: "method_not_allowed" });
       if (url.pathname === "/api/usage") return json(response, 200, await collectUsageFromSessionDirectory(sessionRoot, { ...usageOptions, now: now(), pricing: readModelPricing() }));
      if (url.pathname === "/api/status") return json(response, 200, await readDashboardStatus({ configPath, authPath, ccSwitchDbPath, fetchImpl, now: now().getTime() }));
      if (url.pathname === "/api/themes") return json(response, 200, await readThemeCatalog(themeStateRoot));
      if (url.pathname === "/api/themes/switch") return json(response, 405, { error: "post_required" });
      const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const file = path.resolve(safeRoot, relative);
      if (file !== safeRoot && !file.startsWith(`${safeRoot}${path.sep}`)) return json(response, 400, { error: "invalid_path" });
      const body = await fs.readFile(file);
      response.writeHead(200, { "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
      response.end(body);
    } catch (error) {
      if (error?.code === "ENOENT") return json(response, 404, { error: "not_found" });
      json(response, 500, { error: "dashboard_error" });
    }
  });
  return server;
}

export { parseProviderConfig, readCurrentCcSwitchProviderName, readDashboardStatus };

export async function listenDashboardServer(options = {}) {
  const port = Number(options.port ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid dashboard port: ${port}`);
  const server = createDashboardServer(options);
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return { server, port: server.address().port };
}

const entryPath = typeof __filename === "string" ? __filename : fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(entryPath)) {
  const args = new Map();
  for (let i = 2; i < process.argv.length; i += 1) { if (process.argv[i].startsWith("--")) args.set(process.argv[i], process.argv[i + 1]); }
  listenDashboardServer({ port: Number(args.get("--port") ?? 0), sessionRoot: args.get("--sessions") || defaultSessionRoot })
    .then(({ server, port }) => {
      console.log(JSON.stringify({ port, url: `http://127.0.0.1:${port}/` }));
      const shutdown = () => server.close(() => process.exit(0));
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    })
    .catch(error => { console.error(error); process.exitCode = 1; });
}
