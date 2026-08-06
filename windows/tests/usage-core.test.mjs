import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  calculateCostUsd,
  collectUsageFromSessionDirectory,
  parseSessionJsonl,
} from "../dashboard/usage-core.mjs";

const line = (timestamp, type, payload) => JSON.stringify({ timestamp, type, payload });

const fixture = [
  line("2026-08-05T23:50:00.000Z", "session_meta", {
    id: "session-a",
    model_provider: "custom",
  }),
  line("2026-08-05T23:50:00.000Z", "turn_context", {
    model: "gpt-5.6-luna",
  }),
  line("2026-08-05T23:51:00.000Z", "event_msg", {
    type: "token_count",
    info: {
      total_token_usage: {
        input_tokens: 100,
        cached_input_tokens: 40,
        cache_write_input_tokens: 5,
        output_tokens: 10,
        total_tokens: 110,
      },
      last_token_usage: {
        input_tokens: 100,
        cached_input_tokens: 40,
        cache_write_input_tokens: 5,
        output_tokens: 10,
        total_tokens: 110,
      },
    },
  }),
  line("2026-08-05T23:52:00.000Z", "event_msg", {
    type: "token_count",
    info: {
      total_token_usage: {
        input_tokens: 160,
        cached_input_tokens: 70,
        cache_write_input_tokens: 8,
        output_tokens: 17,
        total_tokens: 177,
      },
      last_token_usage: {
        input_tokens: 60,
        cached_input_tokens: 30,
        cache_write_input_tokens: 3,
        output_tokens: 7,
        total_tokens: 67,
      },
    },
  }),
  // Repeated snapshots are common and must not double count a request.
  line("2026-08-05T23:52:01.000Z", "event_msg", {
    type: "token_count",
    info: {
      total_token_usage: {
        input_tokens: 160,
        cached_input_tokens: 70,
        cache_write_input_tokens: 8,
        output_tokens: 17,
        total_tokens: 177,
      },
      last_token_usage: {
        input_tokens: 60,
        cached_input_tokens: 30,
        cache_write_input_tokens: 3,
        output_tokens: 7,
        total_tokens: 67,
      },
    },
  }),
  "{malformed-json",
].join("\n");

const parsed = parseSessionJsonl(fixture, { fileId: "session-a.jsonl" });
assert.equal(parsed.sessionId, "session-a");
assert.equal(parsed.modelProvider, "custom");
assert.equal(parsed.model, "gpt-5.6-luna");
assert.equal(parsed.usage.length, 2);
assert.deepEqual(parsed.usage[0], {
  timestamp: "2026-08-05T23:51:00.000Z",
  sessionId: "session-a",
  modelProvider: "custom",
  model: "gpt-5.6-luna",
  input: 100,
  output: 10,
  cacheRead: 40,
  cacheCreate: 5,
  total: 110,
});
assert.deepEqual(parsed.usage[1], {
  timestamp: "2026-08-05T23:52:00.000Z",
  sessionId: "session-a",
  modelProvider: "custom",
  model: "gpt-5.6-luna",
  input: 60,
  output: 7,
  cacheRead: 30,
  cacheCreate: 3,
  total: 67,
});
assert.equal(parsed.diagnostics.invalidLines, 1);
assert.equal(parsed.diagnostics.duplicateSnapshots, 1);

const resetFixture = [
  line("2026-08-06T00:00:00.000Z", "session_meta", {
    id: "session-reset",
    model_provider: "openai",
    model: "gpt-5-codex",
  }),
  line("2026-08-06T00:01:00.000Z", "event_msg", {
    type: "token_count",
    info: { total_token_usage: { input_tokens: 80, cached_input_tokens: 20, output_tokens: 8 } },
  }),
  // A lower cumulative snapshot starts a new turn/counter and is counted as its own usage.
  line("2026-08-06T00:02:00.000Z", "event_msg", {
    type: "token_count",
    info: { total_token_usage: { input_tokens: 12, cached_input_tokens: 4, output_tokens: 2 } },
  }),
].join("\n");
const reset = parseSessionJsonl(resetFixture, { fileId: "reset.jsonl" });
assert.deepEqual(reset.usage.map(item => [item.input, item.output, item.cacheRead]), [
  [80, 8, 20],
  [12, 2, 4],
]);

const unknownModel = parseSessionJsonl([
  line("2026-08-06T01:00:00.000Z", "session_meta", { id: "unknown", model_provider: "custom" }),
  line("2026-08-06T01:01:00.000Z", "event_msg", {
    type: "token_count",
    info: { total_token_usage: { input_tokens: 10, output_tokens: 1 } },
  }),
].join("\n"), { fileId: "unknown.jsonl" });
  assert.equal(unknownModel.model, "unknown");
  assert.equal(unknownModel.usage[0].model, "unknown");

const pricing = new Map([
  ["gpt-5.6-luna", {
    input: 0.2,
    output: 1.2,
    cacheRead: 0.05,
    cacheCreate: 0.25,
  }],
]);
assert.equal(calculateCostUsd({ input: 100, output: 10, cacheRead: 40, cacheCreate: 5 }, pricing, "custom/gpt-5.6-luna"), 0.00002625);
assert.equal(calculateCostUsd({ input: 100, output: 10, cacheRead: 40, cacheCreate: 5 }, pricing, "custom/unknown"), null);

const unknownRoot = await fs.mkdtemp(path.join(os.tmpdir(), "dream-unknown-model-"));
try {
  await fs.writeFile(path.join(unknownRoot, "unknown.jsonl"), [
    line("2026-08-06T01:00:00.000Z", "event_msg", { type: "token_count", info: { total_token_usage: { input_tokens: 10, output_tokens: 1 } } }),
  ].join("\n"), "utf8");
  const unknownAggregate = await collectUsageFromSessionDirectory(unknownRoot, { now: new Date("2026-08-06T02:00:00.000Z"), timeZone: "UTC", days: 1, hours: 2 });
  assert.deepEqual(unknownAggregate.models, []);
  assert.equal(unknownAggregate.meta.unknownModelFiles, 1);
  assert.equal(unknownAggregate.meta.eventsCounted, 0);
} finally { await fs.rm(unknownRoot, { recursive: true, force: true }); }

const lateIdentity = parseSessionJsonl([
  line("2026-08-06T01:10:00.000Z", "event_msg", {
    type: "token_count",
    info: { total_token_usage: { input_tokens: 7, output_tokens: 1 } },
  }),
  line("2026-08-06T01:11:00.000Z", "session_meta", {
    id: "late-identity",
    model_provider: "custom-provider",
    model: "provider-model",
  }),
].join("\n"), { fileId: "late.jsonl" });
assert.equal(lateIdentity.usage[0].sessionId, "late-identity");
assert.equal(lateIdentity.usage[0].modelProvider, "custom-provider");
assert.equal(lateIdentity.usage[0].model, "provider-model");

const switchedModel = parseSessionJsonl([
  line("2026-08-06T01:20:00.000Z", "session_meta", { id: "switch", model_provider: "custom" }),
  line("2026-08-06T01:21:00.000Z", "turn_context", { model: "model-a" }),
  line("2026-08-06T01:22:00.000Z", "event_msg", { type: "token_count", info: { total_token_usage: { input_tokens: 100, output_tokens: 10 }, last_token_usage: { input_tokens: 100, output_tokens: 10 } } }),
  line("2026-08-06T01:23:00.000Z", "turn_context", { model: "model-b" }),
  line("2026-08-06T01:24:00.000Z", "event_msg", { type: "token_count", info: { total_token_usage: { input_tokens: 100, output_tokens: 10 }, last_token_usage: { input_tokens: 20, output_tokens: 3 } } }),
].join("\n"), { fileId: "switch.jsonl" });
assert.deepEqual(switchedModel.usage.map(item => [item.model, item.total]), [["model-a", 110], ["model-b", 23]]);

const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "dream-usage-core-"));
try {
  const nested = path.join(temporaryRoot, "2026", "08", "06");
  await fs.mkdir(nested, { recursive: true });
  await fs.writeFile(path.join(nested, "session-a.jsonl"), fixture, "utf8");
  await fs.writeFile(path.join(nested, "session-b.jsonl"), [
    line("2026-08-06T00:05:00.000Z", "session_meta", {
      id: "session-b",
      model_provider: "openai",
      model: "gpt-5-codex",
    }),
    line("2026-08-06T00:06:00.000Z", "event_msg", {
      type: "token_count",
      info: {
        total_token_usage: { input_tokens: 20, output_tokens: 4, cached_input_tokens: 2 },
      },
    }),
  ].join("\n"), "utf8");
  await fs.writeFile(path.join(nested, "ignore.txt"), "not a session", "utf8");

  const result = await collectUsageFromSessionDirectory(temporaryRoot, {
    now: new Date("2026-08-06T02:00:00.000Z"),
    timeZone: "UTC",
    days: 2,
    hours: 4,
    pricing,
  });

  assert.deepEqual(result.models, [
    {
      id: "custom/gpt-5.6-luna",
      label: "gpt-5.6-luna",
      provider: "custom",
      totalTokens: 177,
      input: 160,
      output: 17,
      cacheRead: 70,
      cacheCreate: 8,
      costUsd: 0.0000423,
    },
    {
      id: "openai/gpt-5-codex",
      label: "gpt-5-codex",
      provider: "openai",
      totalTokens: 24,
      input: 20,
      output: 4,
      cacheRead: 2,
      cacheCreate: 0,
      costUsd: null,
    },
  ]);
  assert.deepEqual(result.daily, [
    { date: "2026-08-05", values: { "custom/gpt-5.6-luna": 177 }, costUsd: 0.0000423 },
    { date: "2026-08-06", values: { "openai/gpt-5-codex": 24 }, costUsd: null },
  ]);
  assert.deepEqual(result.hourly, [
    { hour: "2026-08-05T23:00", input: 160, output: 17, cacheRead: 70, cacheCreate: 8, costUsd: 0.0000423 },
    { hour: "2026-08-06T00:00", input: 20, output: 4, cacheRead: 2, cacheCreate: 0, costUsd: null },
    { hour: "2026-08-06T01:00", input: 0, output: 0, cacheRead: 0, cacheCreate: 0, costUsd: null },
    { hour: "2026-08-06T02:00", input: 0, output: 0, cacheRead: 0, cacheCreate: 0, costUsd: null },
  ]);
  assert.deepEqual(result.meta, {
    source: "codex-session-jsonl",
    costSource: "cc-switch-model-pricing",
    costKind: "estimated",
    filesScanned: 2,
    eventsCounted: 3,
    invalidLines: 1,
  unknownModelFiles: 0,
  errors: 0,
  timeZone: "UTC",
  });
} finally {
  await fs.rm(temporaryRoot, { recursive: true, force: true });
}

console.log("PASS: Codex session JSONL usage is parsed, deduplicated, and aggregated by real model.");
