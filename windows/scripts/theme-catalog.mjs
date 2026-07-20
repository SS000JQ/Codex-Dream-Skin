import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { readImageMetadata } from "./image-metadata.mjs";

export const THEME_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const CACHE_VERSION = "v1";
const THUMBNAIL_WIDTH = 320;
const THUMBNAIL_HEIGHT = 180;
const UNAVAILABLE_ERROR = "不可用";

function validateThemeIdSyntax(value) {
  if (typeof value !== "string" || !THEME_ID_PATTERN.test(value)) {
    throw new Error("Theme ID is invalid");
  }
  return value;
}

export function validateManagedThemeId(value, knownIds) {
  const themeId = validateThemeIdSyntax(value);
  if (!(knownIds instanceof Set) || !knownIds.has(themeId)) {
    throw new Error("Theme ID is unavailable");
  }
  return themeId;
}

export function validateThemeSwitchMessage(raw) {
  if (typeof raw !== "string") throw new Error("Theme switch message must be JSON text");
  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    throw new Error("Theme switch message is invalid JSON");
  }
  if (!message || typeof message !== "object" || Array.isArray(message) ||
      Object.getPrototypeOf(message) !== Object.prototype) {
    throw new Error("Theme switch message must be one plain object");
  }
  const keys = Object.keys(message).sort();
  if (keys.length !== 3 || keys[0] !== "action" || keys[1] !== "requestId" ||
      keys[2] !== "themeId") {
    throw new Error("Theme switch message has unsupported fields");
  }
  if (message.action !== "switchTheme") throw new Error("Theme switch action is invalid");
  if (typeof message.requestId !== "string" || !REQUEST_ID_PATTERN.test(message.requestId)) {
    throw new Error("Theme switch request ID is invalid");
  }
  validateThemeIdSyntax(message.themeId);
  return {
    action: message.action,
    requestId: message.requestId,
    themeId: message.themeId,
  };
}

function runPowerShellProcess(scriptPath, args) {
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy", "Bypass",
      "-File", scriptPath,
      ...args,
    ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`PowerShell helper failed with exit code ${code}: ${stderr.trim()}`));
    });
  });
}

function stdoutText(result) {
  if (typeof result === "string") return result;
  if (Buffer.isBuffer(result)) return result.toString("utf8");
  if (result && typeof result.stdout === "string") return result.stdout;
  if (result && Buffer.isBuffer(result.stdout)) return result.stdout.toString("utf8");
  throw new Error("PowerShell helper returned an unsupported result");
}

function parseSwitchResult(result, expectedThemeId) {
  let parsed;
  try {
    parsed = JSON.parse(stdoutText(result).trim());
  } catch {
    throw new Error("Theme switch helper returned invalid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || parsed.ok !== true ||
      parsed.themeId !== expectedThemeId || typeof parsed.name !== "string" ||
      parsed.name.length < 1 || parsed.name.length > 120 || /[\u0000-\u001f]/.test(parsed.name)) {
    throw new Error("Theme switch helper returned an invalid result");
  }
  return { ok: true, themeId: parsed.themeId, name: parsed.name };
}

function safeDirectoryId(directoryName, reservedIds) {
  let value = directoryName
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 96)
    .replace(/[-_]+$/, "");
  if (!THEME_ID_PATTERN.test(value)) value = "unavailable";
  if (reservedIds.has(value)) {
    const suffix = createHash("sha256").update(directoryName).digest("hex").slice(0, 10);
    value = `${value.slice(0, 85).replace(/[-_]+$/, "")}-${suffix}`;
  }
  reservedIds.add(value);
  return value;
}

function unavailableItem(directoryName, reservedIds) {
  const id = safeDirectoryId(directoryName, reservedIds);
  return {
    id,
    name: id,
    available: false,
    thumbnailDataUrl: null,
    error: UNAVAILABLE_ERROR,
  };
}

function thumbnailFingerprint(themeId, appearance, imageStat) {
  return createHash("sha256")
    .update(`${themeId}${appearance}${imageStat.size}${imageStat.mtimeMs}${CACHE_VERSION}`)
    .digest("hex");
}

function normalizeAppearance(appearance) {
  if (appearance !== "light" && appearance !== "dark") {
    throw new Error("Theme catalog appearance must be light or dark");
  }
  return appearance;
}

function themeAccent(theme) {
  return theme.colors?.accent ?? theme.palette?.accent ?? null;
}

export function createThemeCatalogService({
  stateRoot,
  skillRoot,
  runPowerShell = runPowerShellProcess,
  readTheme,
}) {
  if (typeof stateRoot !== "string" || !path.isAbsolute(stateRoot) ||
      typeof skillRoot !== "string" || !path.isAbsolute(skillRoot)) {
    throw new Error("Theme catalog roots must be absolute paths");
  }
  if (typeof runPowerShell !== "function" || typeof readTheme !== "function") {
    throw new Error("Theme catalog process and theme-reader adapters are required");
  }

  const themesRoot = path.join(stateRoot, "themes");
  const activeRoot = path.join(stateRoot, "active-theme");
  const cacheRoot = path.join(stateRoot, "theme-thumbnails", CACHE_VERSION);
  const thumbnailScript = path.join(skillRoot, "scripts", "theme-thumbnail-windows.ps1");
  const switchScript = path.join(skillRoot, "scripts", "theme-switch-windows.ps1");
  const cacheWork = new Map();
  const currentCacheByThemeAppearance = new Map();
  const catalogs = new Map();
  let lastAppearance = "dark";
  let switchInFlight = false;
  let disposed = false;

  function assertActive() {
    if (disposed) throw new Error("Theme catalog service is disposed");
  }

  async function activeThemeId() {
    try {
      const loaded = await readTheme(activeRoot);
      return validateThemeIdSyntax(loaded?.theme?.id);
    } catch {
      return null;
    }
  }

  async function cacheThumbnail(themeId, appearance, source) {
    const imageStat = source.imageStat ?? await fs.stat(source.imagePath);
    if (!imageStat.isFile()) throw new Error("Thumbnail source is not a file");
    const fingerprint = thumbnailFingerprint(themeId, appearance, imageStat);
    const outputPath = path.join(cacheRoot, `${fingerprint}.jpg`);
    const cacheKey = `${themeId}\0${appearance}`;

    if (!cacheWork.has(fingerprint)) {
      let work;
      work = (async () => {
        await fs.mkdir(cacheRoot, { recursive: true });
        let bytes = null;
        try {
          bytes = await fs.readFile(outputPath);
          const metadata = readImageMetadata(bytes, ".jpg");
          if (!metadata || metadata.width !== THUMBNAIL_WIDTH || metadata.height !== THUMBNAIL_HEIGHT) {
            bytes = null;
          }
        } catch (error) {
          if (error?.code !== "ENOENT") throw error;
        }
        if (!bytes) {
          await fs.rm(outputPath, { force: true });
          await runPowerShell(thumbnailScript, [
            "-InputPath", source.imagePath,
            "-OutputPath", outputPath,
            "-Width", String(THUMBNAIL_WIDTH),
            "-Height", String(THUMBNAIL_HEIGHT),
          ]);
          bytes = await fs.readFile(outputPath);
          const metadata = readImageMetadata(bytes, ".jpg");
          if (!metadata || metadata.width !== THUMBNAIL_WIDTH || metadata.height !== THUMBNAIL_HEIGHT) {
            await fs.rm(outputPath, { force: true });
            throw new Error("Thumbnail helper produced an invalid image");
          }
        }

        const previousPath = currentCacheByThemeAppearance.get(cacheKey);
        currentCacheByThemeAppearance.set(cacheKey, outputPath);
        if (previousPath && previousPath !== outputPath) {
          await fs.rm(previousPath, { force: true });
        }
        return `data:image/jpeg;base64,${bytes.toString("base64")}`;
      })().finally(() => {
        if (cacheWork.get(fingerprint) === work) cacheWork.delete(fingerprint);
      });
      cacheWork.set(fingerprint, work);
    }
    return cacheWork.get(fingerprint);
  }

  async function childDirectories() {
    try {
      const entries = await fs.readdir(themesRoot, { withFileTypes: true });
      return entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
        .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
    } catch (error) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }
  }

  async function buildCatalog(appearance) {
    assertActive();
    const normalizedAppearance = normalizeAppearance(appearance);
    const [entries, activeId] = await Promise.all([childDirectories(), activeThemeId()]);
    const candidates = await Promise.all(entries.map(async (entry) => {
      const directory = path.join(themesRoot, entry.name);
      try {
        const loaded = await readTheme(directory);
        validateThemeIdSyntax(loaded?.theme?.id);
        if (!loaded?.theme || !loaded?.assets?.background) throw new Error("Theme package is incomplete");
        return { entry, loaded };
      } catch {
        return { entry, loaded: null };
      }
    }));

    const idCounts = new Map();
    for (const candidate of candidates) {
      const id = candidate.loaded?.theme?.id;
      if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    }
    const reservedIds = new Set([...idCounts.entries()]
      .filter(([, count]) => count === 1).map(([id]) => id));
    const themes = [];
    for (const candidate of candidates) {
      const loaded = candidate.loaded;
      if (!loaded || idCounts.get(loaded.theme.id) !== 1) {
        themes.push(unavailableItem(candidate.entry.name, reservedIds));
        continue;
      }
      try {
        const preferredKey = normalizedAppearance === "dark" ? "homeDark" : "homeLight";
        const thumbnailSourceKey = loaded.assets[preferredKey] ? preferredKey : "background";
        const thumbnailDataUrl = await cacheThumbnail(
          loaded.theme.id,
          normalizedAppearance,
          loaded.assets[thumbnailSourceKey],
        );
        themes.push({
          id: loaded.theme.id,
          name: loaded.theme.name || loaded.theme.id,
          available: true,
          active: loaded.theme.id === activeId,
          accent: themeAccent(loaded.theme),
          thumbnailDataUrl,
          thumbnailSourceKey,
        });
      } catch {
        themes.push(unavailableItem(candidate.entry.name, reservedIds));
      }
    }
    themes.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
    return { activeThemeId: activeId, themes };
  }

  async function list({ appearance }) {
    const normalizedAppearance = normalizeAppearance(appearance);
    lastAppearance = normalizedAppearance;
    const catalog = await buildCatalog(normalizedAppearance);
    catalogs.set(normalizedAppearance, catalog);
    return catalog;
  }

  async function switchTheme(themeId) {
    assertActive();
    if (switchInFlight) throw new Error("Theme switch is already in progress (busy)");
    switchInFlight = true;
    try {
      const requestedAppearance = lastAppearance;
      const latestCatalog = await buildCatalog(requestedAppearance);
      catalogs.set(requestedAppearance, latestCatalog);
      const knownIds = new Set(latestCatalog.themes
        .filter((item) => item.available).map((item) => item.id));
      const managedThemeId = validateManagedThemeId(themeId, knownIds);
      const helperResult = await runPowerShell(switchScript, [
        "-ThemeId", managedThemeId,
        "-StateRoot", stateRoot,
        "-SkillRoot", skillRoot,
      ]);
      const result = parseSwitchResult(helperResult, managedThemeId);
      const [lightCatalog, darkCatalog] = await Promise.all([
        buildCatalog("light"),
        buildCatalog("dark"),
      ]);
      catalogs.set("light", lightCatalog);
      catalogs.set("dark", darkCatalog);
      return { ...result, catalog: catalogs.get(requestedAppearance) };
    } finally {
      switchInFlight = false;
    }
  }

  function dispose() {
    disposed = true;
    catalogs.clear();
    currentCacheByThemeAppearance.clear();
  }

  return { list, switchTheme, dispose };
}
