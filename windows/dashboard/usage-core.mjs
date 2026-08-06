import fs from "node:fs/promises";
import path from "node:path";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

const numeric = (value) => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;
const decimal = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : null;
const usageShape = (value = {}) => {
  const input = numeric(value.input_tokens ?? value.input);
  const output = numeric(value.output_tokens ?? value.output);
  const cacheRead = numeric(value.cached_input_tokens ?? value.cacheRead ?? value.cache_read);
  const cacheCreate = numeric(value.cache_write_input_tokens ?? value.cacheCreate ?? value.cache_create);
  const explicitTotal = numeric(value.total_tokens ?? value.total);
  return { input, output, cacheRead, cacheCreate, total: explicitTotal || input + output };
};
const modelId = (provider, model) => `${provider || "unknown"}/${model || "unknown"}`;
const parsedFileCache = new Map();

function pricingFor(pricing, id, model) {
  if (!pricing) return null;
  const candidates = [id, model, String(model || "").toLowerCase()];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const value = pricing instanceof Map ? pricing.get(candidate) : pricing[candidate];
    if (value) return value;
  }
  return null;
}

/** Calculate CC-Switch-style model cost in USD without mutating any source data. */
export function calculateCostUsd(value, pricing, id = "", model = String(id).split("/").pop()) {
  const price = pricingFor(pricing, id, model);
  if (!price) return null;
  const input = numeric(value.input);
  const output = numeric(value.output);
  const cacheRead = numeric(value.cacheRead ?? value.cache_read);
  const cacheCreate = numeric(value.cacheCreate ?? value.cache_create);
  const inputRate = decimal(price.input ?? price.input_cost_per_million);
  const outputRate = decimal(price.output ?? price.output_cost_per_million);
  const cacheReadRate = decimal(price.cacheRead ?? price.cache_read_cost_per_million);
  const cacheCreateRate = decimal(price.cacheCreate ?? price.cache_creation_cost_per_million);
  if ([inputRate, outputRate, cacheReadRate, cacheCreateRate].some(rate => rate === null)) return null;
  // Codex input includes cached tokens, matching CC-Switch's cache-inclusive semantics.
  const billableInput = Math.max(0, input - cacheRead - cacheCreate);
  return Number(((billableInput * inputRate + output * outputRate + cacheRead * cacheReadRate + cacheCreate * cacheCreateRate) / 1_000_000).toFixed(12));
}

function createSessionParser({ fileId = "session.jsonl" } = {}) {
  let sessionId = path.basename(fileId, path.extname(fileId));
  let provider = "unknown";
  let model = "unknown";
  let previousTotal = null;
  let lastAcceptedSignature = null;
  let lastAcceptedModel = "unknown";
  let lastAcceptedProvider = "unknown";
  const usage = [];
  const pendingIdentity = [];
  const diagnostics = { invalidLines: 0, duplicateSnapshots: 0 };
  const applyIdentity = () => {
    if (model === "unknown") return;
    while (pendingIdentity.length) {
      const event = pendingIdentity.shift();
      event.sessionId = sessionId;
      event.modelProvider = provider;
      event.model = model;
      usage.push(event);
    }
  };
  const processLine = (line) => {
    if (!line.trim()) return;
    let record;
    try { record = JSON.parse(line); } catch { diagnostics.invalidLines += 1; return; }
    const payload = record?.payload ?? {};
    if (record.type === "session_meta") {
      sessionId = String(payload.id ?? payload.session_id ?? sessionId);
      provider = String(payload.model_provider ?? payload.provider ?? provider);
      if (payload.model) model = String(payload.model);
      applyIdentity();
      return;
    }
    if (record.type === "turn_context") {
      if (payload.model) model = String(payload.model);
      if (payload.model_provider) provider = String(payload.model_provider);
      applyIdentity();
      return;
    }
    if (record.type !== "event_msg" || payload.type !== "token_count") return;
    const info = payload.info ?? {};
    const cumulative = usageShape(info.total_token_usage ?? info.total ?? {});
    const delta = usageShape(info.last_token_usage ?? {});
    const signature = JSON.stringify([cumulative.input, cumulative.output, cumulative.cacheRead, cumulative.cacheCreate, cumulative.total, model, provider]);
    if (signature === lastAcceptedSignature) { diagnostics.duplicateSnapshots += 1; return; }
    const identityChanged = model !== lastAcceptedModel || provider !== lastAcceptedProvider;
    const movedForward = previousTotal === null || cumulative.total > previousTotal || identityChanged ||
      (cumulative.total === 0 && delta.total > 0);
    if (!movedForward) {
      if (previousTotal !== null && cumulative.total < previousTotal) previousTotal = null;
      if (previousTotal !== null) { diagnostics.duplicateSnapshots += 1; return; }
    }
    const amount = delta.total > 0 || delta.input > 0 || delta.output > 0 || delta.cacheRead > 0 || delta.cacheCreate > 0
      ? delta
      : cumulative;
    if (amount.total === 0) return;
    previousTotal = cumulative.total;
    lastAcceptedSignature = signature;
    lastAcceptedModel = model;
    lastAcceptedProvider = provider;
    const event = { timestamp: String(record.timestamp ?? new Date(0).toISOString()), sessionId, modelProvider: provider, model,
      input: amount.input, output: amount.output, cacheRead: amount.cacheRead, cacheCreate: amount.cacheCreate, total: amount.total };
    if (model === "unknown") pendingIdentity.push(event);
    else usage.push(event);
  };
  const finish = () => {
    usage.push(...pendingIdentity);
    return { sessionId, modelProvider: provider, model, usage, diagnostics };
  };
  return { processLine, finish };
}

export function parseSessionJsonl(text, options = {}) {
  const parser = createSessionParser(options);
  for (const line of String(text ?? "").split(/\r?\n/)) parser.processLine(line);
  return parser.finish();
}

async function parseSessionJsonlFile(file, options = {}) {
  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  const parser = createSessionParser({ ...options, fileId: file });
  try {
    for await (const line of lines) parser.processLine(line);
    return parser.finish();
  } finally {
    lines.close();
    input.destroy();
  }
}

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: `${map.year}-${map.month}-${map.day}`, hour: `${map.year}-${map.month}-${map.day}T${map.hour}:00` };
}

export async function collectUsageFromSessionDirectory(root, { now = new Date(), timeZone = "Asia/Shanghai", days = 7, hours = 24, pricing = null } = {}) {
  const files = [];
  async function walk(dir) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); }
    catch { return; }
    for (const item of entries) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) await walk(full);
      else if (item.isFile() && item.name.toLowerCase().endsWith(".jsonl")) files.push(full);
    }
  }
  await walk(root);
  // Limit parsing to the requested rolling window before grouping by day.
  const cutoff = now.getTime() - Math.max(days, 1) * 86400000;
  const parsed = [];
  let invalidLines = 0;
  let errors = 0;
  const unknownModelFiles = new Set();
  for (const file of files) {
    let stat;
    try { stat = await fs.stat(file); } catch { errors += 1; continue; }
    if (stat.mtimeMs < cutoff) continue;
    const cacheKey = `${stat.mtimeMs}:${stat.size}`;
    let result = parsedFileCache.get(file);
    if (!result || result.cacheKey !== cacheKey) {
      try { result = { cacheKey, parsed: await parseSessionJsonlFile(file) }; }
      catch { errors += 1; continue; }
      parsedFileCache.set(file, result);
    }
    result = result.parsed;
    invalidLines += result.diagnostics.invalidLines;
    if (result.usage.some((event) => event.model === "unknown")) unknownModelFiles.add(file);
    for (const event of result.usage) {
      const timestamp = new Date(event.timestamp);
      if (Number.isNaN(timestamp.getTime()) || timestamp.getTime() < cutoff) continue;
      parsed.push({ ...event, timestamp });
    }
  }
  parsed.sort((a, b) => a.timestamp - b.timestamp);
  const models = new Map();
  const daily = new Map();
  const hourly = new Map();
  const earliestDate = zonedParts(new Date(now.getTime() - Math.max(days - 1, 0) * 86400000), timeZone).date;
  for (const event of parsed) {
    const id = modelId(event.modelProvider, event.model);
    if (event.model === "unknown") continue;
    const eventCost = calculateCostUsd(event, pricing, id, event.model);
    const current = models.get(id) ?? { id, label: event.model, provider: event.modelProvider, totalTokens: 0, input: 0, output: 0, cacheRead: 0, cacheCreate: 0, costTotal: 0, costKnown: Boolean(pricing) };
    models.set(id, { ...current, totalTokens: current.totalTokens + event.total, input: current.input + event.input, output: current.output + event.output, cacheRead: current.cacheRead + event.cacheRead, cacheCreate: current.cacheCreate + event.cacheCreate, costTotal: current.costTotal + (eventCost || 0), costKnown: current.costKnown && eventCost !== null });
    const day = zonedParts(event.timestamp, timeZone).date;
    if (day < earliestDate) continue;
    const dayValues = daily.get(day) ?? { values: {}, costTotal: 0, costKnown: Boolean(pricing) };
    dayValues.values[id] = numeric(dayValues.values[id]) + event.total;
    dayValues.costTotal += eventCost || 0;
    dayValues.costKnown = dayValues.costKnown && eventCost !== null;
    daily.set(day, dayValues);
    const hour = zonedParts(event.timestamp, timeZone).hour;
    const currentHour = hourly.get(hour) ?? { hour, input: 0, output: 0, cacheRead: 0, cacheCreate: 0, costTotal: 0, costKnown: Boolean(pricing) };
    hourly.set(hour, { ...currentHour, input: currentHour.input + event.input, output: currentHour.output + event.output, cacheRead: currentHour.cacheRead + event.cacheRead, cacheCreate: currentHour.cacheCreate + event.cacheCreate, costTotal: currentHour.costTotal + (eventCost || 0), costKnown: currentHour.costKnown && eventCost !== null });
  }
  const dateKeys = []; for (let i = days - 1; i >= 0; i -= 1) { const d = new Date(now.getTime() - i * 86400000); dateKeys.push(zonedParts(d, timeZone).date); }
  const hourKeys = []; for (let i = hours - 1; i >= 0; i -= 1) { const d = new Date(now.getTime() - i * 3600000); hourKeys.push(zonedParts(d, timeZone).hour); }
  const publicModels = [...models.values()].sort((a, b) => b.totalTokens - a.totalTokens).map(({ costTotal, costKnown, ...model }) => ({ ...model, costUsd: costKnown ? Number(costTotal.toFixed(12)) : null }));
  return { models: publicModels, daily: dateKeys.map(date => { const value = daily.get(date) ?? { values: {}, costTotal: 0, costKnown: false }; return { date, values: value.values, costUsd: value.costKnown ? Number(value.costTotal.toFixed(12)) : null }; }), hourly: hourKeys.map(hour => { const value = hourly.get(hour) ?? { hour, input: 0, output: 0, cacheRead: 0, cacheCreate: 0, costTotal: 0, costKnown: false }; return { hour: value.hour, input: value.input, output: value.output, cacheRead: value.cacheRead, cacheCreate: value.cacheCreate, costUsd: value.costKnown ? Number(value.costTotal.toFixed(12)) : null }; }), meta: { source: "codex-session-jsonl", costSource: pricing ? "cc-switch-model-pricing" : "unavailable", costKind: pricing ? "estimated" : "unavailable", filesScanned: files.length, eventsCounted: parsed.filter(event => event.model !== "unknown").length, invalidLines, unknownModelFiles: unknownModelFiles.size, errors, timeZone } };
}
