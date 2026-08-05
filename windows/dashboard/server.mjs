import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectUsageFromSessionDirectory } from "./usage-core.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultSessionRoot = path.join(process.env.USERPROFILE || process.env.HOME || "", ".codex", "sessions");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

export function createDashboardServer({ sessionRoot = defaultSessionRoot, staticRoot = here, timeZone = "Asia/Shanghai", now = () => new Date() } = {}) {
  const safeRoot = path.resolve(staticRoot);
  const usageOptions = { now: now(), timeZone, days: 7, hours: 24 };
  const json = (response, status, body) => { response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); response.end(JSON.stringify(body)); };
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      if (request.method !== "GET") return json(response, 405, { error: "method_not_allowed" });
      if (url.pathname === "/api/usage") return json(response, 200, await collectUsageFromSessionDirectory(sessionRoot, { ...usageOptions, now: now() }));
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

export async function listenDashboardServer(options = {}) {
  const port = Number(options.port ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid dashboard port: ${port}`);
  const server = createDashboardServer(options);
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return { server, port: server.address().port };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = new Map();
  for (let i = 2; i < process.argv.length; i += 1) { if (process.argv[i].startsWith("--")) args.set(process.argv[i], process.argv[i + 1]); }
  const { port } = await listenDashboardServer({ port: Number(args.get("--port") ?? 0), sessionRoot: args.get("--sessions") || defaultSessionRoot });
  console.log(JSON.stringify({ port, url: `http://127.0.0.1:${port}/` }));
}
