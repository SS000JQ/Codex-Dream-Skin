import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { listenDashboardServer, parseProviderConfig, readDashboardStatus } from "../dashboard/server.mjs";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "dream-dashboard-server-"));
try {
  const sessions = path.join(root, "sessions");
  const staticRoot = path.join(root, "static");
  const configPath = path.join(root, "config.toml");
  const authPath = path.join(root, "auth.json");
  await fs.mkdir(sessions, { recursive: true });
  await fs.mkdir(staticRoot, { recursive: true });
  await fs.writeFile(configPath, 'model_provider = "custom"\n[model_providers.custom]\nbase_url = "https://example.test/v1"', "utf8");
  await fs.writeFile(authPath, JSON.stringify({ auth_mode: "api_key", OPENAI_API_KEY: "not-returned" }), "utf8");
  await fs.writeFile(path.join(staticRoot, "index.html"), "dashboard fixture", "utf8");
  await fs.writeFile(path.join(sessions, "one.jsonl"), [
    JSON.stringify({ timestamp: "2026-08-06T01:00:00.000Z", type: "session_meta", payload: { id: "one", model_provider: "custom" } }),
    JSON.stringify({ timestamp: "2026-08-06T01:01:00.000Z", type: "turn_context", payload: { model: "actual-model" } }),
    JSON.stringify({ timestamp: "2026-08-06T01:02:00.000Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 4, output_tokens: 2 } } } }),
  ].join("\n"), "utf8");
  const { server, port } = await listenDashboardServer({ port: 0, sessionRoot: sessions, staticRoot, configPath, authPath, timeZone: "UTC", now: () => new Date("2026-08-06T02:00:00.000Z") });
  try {
    const usage = await (await fetch(`http://127.0.0.1:${port}/api/usage`)).json();
    assert.equal(usage.models[0].id, "custom/actual-model");
    assert.equal(usage.models[0].totalTokens, 6);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/../package.json`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/usage`, { method: "POST" })).status, 405);
    const status = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
    assert.equal(status.readOnly, true);
    assert.equal(status.provider.id, "custom");
    assert.equal(status.provider.name, "example.test");
    assert.equal(status.thirdParty.state, "balance_query_disabled");
  } finally { await new Promise(resolve => server.close(resolve)); }
} finally { await fs.rm(root, { recursive: true, force: true }); }

assert.deepEqual(parseProviderConfig('model_provider = "custom"\n[model_providers.custom]\nbase_url = "https://example.test/v1"'), {
  modelProvider: "custom", providerName: "example.test", baseUrl: "https://example.test",
});
const statusRoot = await fs.mkdtemp(path.join(os.tmpdir(), "dream-dashboard-status-"));
try {
  const configPath = path.join(statusRoot, "config.toml");
  const authPath = path.join(statusRoot, "auth.json");
  await fs.writeFile(configPath, 'model_provider = "custom"\n[model_providers.custom]\nbase_url = "https://example.test/v1"', "utf8");
  await fs.writeFile(authPath, JSON.stringify({ auth_mode: "chatgpt_oauth", tokens: { access_token: "secret-token", account_id: "abcdef123456" } }), "utf8");
  const status = await readDashboardStatus({ configPath, authPath, fetchImpl: async (_url, options) => {
    assert.equal(options.headers.authorization, "Bearer secret-token");
    return { ok: true, async json() { return { rate_limit: { windows: [{ used_percent: 42, reset_at: 1900000000 }] } }; } };
  }, now: 1900000000000 });
  assert.deepEqual(status.provider, { id: "custom", name: "example.test", baseUrl: "https://example.test" });
  assert.deepEqual(status.auth, { loggedIn: true, mode: "chatgpt_oauth", accountId: "abcd...3456" });
  assert.equal(status.official.percentUsed, 42);
  assert.equal(status.official.resetAt, 1900000000);
  assert.equal(JSON.stringify(status).includes("secret-token"), false);
} finally { await fs.rm(statusRoot, { recursive: true, force: true }); }

console.log("PASS: Dashboard server serves local UI and real model usage without path or method escapes.");
