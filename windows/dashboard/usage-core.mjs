import fs from "node:fs/promises";
import path from "node:path";

const numeric = (value) => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;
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

export function parseSessionJsonl(text, { fileId = "session.jsonl" } = {}) {
  let sessionId = path.basename(fileId, path.extname(fileId));
  let provider = "unknown";
  let model = "unknown";
  let previousTotal = null;
  let lastAcceptedSignature = null;
  const usage = [];
  const diagnostics = { invalidLines: 0, duplicateSnapshots: 0 };
  const lines = String(text ?? "").split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    let record;
    try { record = JSON.parse(line); } catch { diagnostics.invalidLines += 1; continue; }
    const payload = record?.payload ?? {};
    if (record.type === "session_meta") {
      const hadUnknownIdentity = provider === "unknown" || model === "unknown";
      sessionId = String(payload.id ?? payload.session_id ?? sessionId);
      provider = String(payload.model_provider ?? payload.provider ?? provider);
      if (payload.model) model = String(payload.model);
      if (hadUnknownIdentity) usage.forEach((event) => {
        event.sessionId = sessionId;
        event.modelProvider = provider;
        event.model = model;
      });
      continue;
    }
    if (record.type === "turn_context") {
      const hadUnknownIdentity = provider === "unknown" || model === "unknown";
      if (payload.model) model = String(payload.model);
      if (payload.model_provider) provider = String(payload.model_provider);
      if (hadUnknownIdentity) usage.forEach((event) => {
        event.modelProvider = provider;
        event.model = model;
      });
      continue;
    }
    if (record.type !== "event_msg" || payload.type !== "token_count") continue;
    const info = payload.info ?? {};
    const cumulative = usageShape(info.total_token_usage ?? info.total ?? {});
    const delta = usageShape(info.last_token_usage ?? {});
    const signature = JSON.stringify([cumulative.input, cumulative.output, cumulative.cacheRead, cumulative.cacheCreate, cumulative.total, model, provider]);
    if (signature === lastAcceptedSignature) { diagnostics.duplicateSnapshots += 1; continue; }
    const movedForward = previousTotal === null || cumulative.total > previousTotal ||
      (cumulative.total === 0 && delta.total > 0);
    if (!movedForward) {
      if (previousTotal !== null && cumulative.total < previousTotal) previousTotal = null;
      if (previousTotal !== null) { diagnostics.duplicateSnapshots += 1; continue; }
    }
    const amount = delta.total > 0 || delta.input > 0 || delta.output > 0 || delta.cacheRead > 0 || delta.cacheCreate > 0
      ? delta
      : cumulative;
    if (amount.total === 0) continue;
    previousTotal = cumulative.total;
    lastAcceptedSignature = signature;
    usage.push({ timestamp: String(record.timestamp ?? new Date(0).toISOString()), sessionId, modelProvider: provider, model,
      input: amount.input, output: amount.output, cacheRead: amount.cacheRead, cacheCreate: amount.cacheCreate, total: amount.total });
  }
  return { sessionId, modelProvider: provider, model, usage, diagnostics };
}

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: `${map.year}-${map.month}-${map.day}`, hour: `${map.year}-${map.month}-${map.day}T${map.hour}:00` };
}

export async function collectUsageFromSessionDirectory(root, { now = new Date(), timeZone = "Asia/Shanghai", days = 7, hours = 24 } = {}) {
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
  const cutoff = now.getTime() - Math.max(days, 1) * 86400000;
  const parsed = [];
  let invalidLines = 0;
  let errors = 0;
  for (const file of files) {
    let stat;
    try { stat = await fs.stat(file); } catch { errors += 1; continue; }
    if (stat.mtimeMs < cutoff) continue;
    const cacheKey = `${stat.mtimeMs}:${stat.size}`;
    let result = parsedFileCache.get(file);
    if (!result || result.cacheKey !== cacheKey) {
      try { result = { cacheKey, parsed: parseSessionJsonl(await fs.readFile(file, "utf8"), { fileId: file }) }; }
      catch { errors += 1; continue; }
      parsedFileCache.set(file, result);
    }
    result = result.parsed;
    invalidLines += result.diagnostics.invalidLines;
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
    const current = models.get(id) ?? { id, label: event.model, provider: event.modelProvider, totalTokens: 0, input: 0, output: 0, cacheRead: 0, cacheCreate: 0 };
    models.set(id, { ...current, totalTokens: current.totalTokens + event.total, input: current.input + event.input, output: current.output + event.output, cacheRead: current.cacheRead + event.cacheRead, cacheCreate: current.cacheCreate + event.cacheCreate });
    const day = zonedParts(event.timestamp, timeZone).date;
    if (day < earliestDate) continue;
    const dayValues = daily.get(day) ?? {};
    dayValues[id] = numeric(dayValues[id]) + event.total;
    daily.set(day, dayValues);
    const hour = zonedParts(event.timestamp, timeZone).hour;
    const currentHour = hourly.get(hour) ?? { hour, input: 0, output: 0, cacheRead: 0, cacheCreate: 0 };
    hourly.set(hour, { ...currentHour, input: currentHour.input + event.input, output: currentHour.output + event.output, cacheRead: currentHour.cacheRead + event.cacheRead, cacheCreate: currentHour.cacheCreate + event.cacheCreate });
  }
  const dateKeys = []; for (let i = days - 1; i >= 0; i -= 1) { const d = new Date(now.getTime() - i * 86400000); dateKeys.push(zonedParts(d, timeZone).date); }
  const hourKeys = []; for (let i = hours - 1; i >= 0; i -= 1) { const d = new Date(now.getTime() - i * 3600000); hourKeys.push(zonedParts(d, timeZone).hour); }
  return { models: [...models.values()].sort((a, b) => b.totalTokens - a.totalTokens), daily: dateKeys.map(date => ({ date, values: daily.get(date) ?? {} })), hourly: hourKeys.map(hour => hourly.get(hour) ?? { hour, input: 0, output: 0, cacheRead: 0, cacheCreate: 0 }), meta: { source: "codex-session-jsonl", filesScanned: files.length, eventsCounted: parsed.filter(event => event.model !== "unknown").length, invalidLines, unknownModelFiles: parsed.filter(event => event.model === "unknown").length, errors, timeZone } };
}
