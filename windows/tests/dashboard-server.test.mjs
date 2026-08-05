import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { listenDashboardServer } from "../dashboard/server.mjs";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "dream-dashboard-server-"));
try {
  const sessions = path.join(root, "sessions");
  const staticRoot = path.join(root, "static");
  await fs.mkdir(sessions, { recursive: true });
  await fs.mkdir(staticRoot, { recursive: true });
  await fs.writeFile(path.join(staticRoot, "index.html"), "dashboard fixture", "utf8");
  await fs.writeFile(path.join(sessions, "one.jsonl"), [
    JSON.stringify({ timestamp: "2026-08-06T01:00:00.000Z", type: "session_meta", payload: { id: "one", model_provider: "custom" } }),
    JSON.stringify({ timestamp: "2026-08-06T01:01:00.000Z", type: "turn_context", payload: { model: "actual-model" } }),
    JSON.stringify({ timestamp: "2026-08-06T01:02:00.000Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 4, output_tokens: 2 } } } }),
  ].join("\n"), "utf8");
  const { server, port } = await listenDashboardServer({ port: 0, sessionRoot: sessions, staticRoot, timeZone: "UTC", now: () => new Date("2026-08-06T02:00:00.000Z") });
  try {
    const usage = await (await fetch(`http://127.0.0.1:${port}/api/usage`)).json();
    assert.equal(usage.models[0].id, "custom/actual-model");
    assert.equal(usage.models[0].totalTokens, 6);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/../package.json`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/usage`, { method: "POST" })).status, 405);
  } finally { server.close(); }
} finally { await fs.rm(root, { recursive: true, force: true }); }

console.log("PASS: Dashboard server serves local UI and real model usage without path or method escapes.");
