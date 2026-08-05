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
const CACHE_FILE_PATTERN = /^[a-f0-9]{64}\.jpg$/;
const POWERSHELL_UTF8_COMMAND = `& {
  $ErrorActionPreference = 'Stop'
  $utf8 = [System.Text.UTF8Encoding]::new($false)
  [Console]::InputEncoding = $utf8
  [Console]::OutputEncoding = $utf8
  $OutputEncoding = $utf8
  $scriptPath = $utf8.GetString(
    [Convert]::FromBase64String($env:CODEX_DREAM_SKIN_HELPER_PATH_B64))
  $parametersJson = $utf8.GetString(
    [Convert]::FromBase64String($env:CODEX_DREAM_SKIN_HELPER_PARAMETERS_B64))
  $parametersObject = $parametersJson | ConvertFrom-Json
  $scriptParameters = @{}
  foreach ($property in $parametersObject.PSObject.Properties) {
    $parameterName = $property.Name
    if ($parameterName -cnotmatch '^[A-Za-z][A-Za-z0-9]*$') {
      throw 'PowerShell helper parameter name is invalid.'
    }
    if ($scriptParameters.ContainsKey($parameterName)) {
      throw 'PowerShell helper parameter name is duplicated.'
    }
    $scriptParameters[$parameterName] = [string]$property.Value
  }
  & $scriptPath @scriptParameters
}`;
const POWERSHELL_UTF8_ENCODED_COMMAND = Buffer.from(
  POWERSHELL_UTF8_COMMAND, "utf16le").toString("base64");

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
  if (!Array.isArray(args) || args.length % 2 !== 0) {
    return Promise.reject(new Error("PowerShell helper arguments must be name/value pairs"));
  }
  const parameters = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    if (typeof name !== "string" || !/^-[A-Za-z][A-Za-z0-9]*$/.test(name) ||
        typeof args[index + 1] !== "string") {
      return Promise.reject(new Error("PowerShell helper argument is invalid"));
    }
    const parameterName = name.slice(1);
    if (Object.hasOwn(parameters, parameterName)) {
      return Promise.reject(new Error("PowerShell helper parameter is duplicated"));
    }
    parameters[parameterName] = args[index + 1];
  }
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy", "Bypass",
      "-EncodedCommand", POWERSHELL_UTF8_ENCODED_COMMAND,
    ], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        CODEX_DREAM_SKIN_HELPER_PATH_B64: Buffer.from(scriptPath, "utf8").toString("base64"),
        CODEX_DREAM_SKIN_HELPER_PARAMETERS_B64: Buffer.from(
          JSON.stringify(parameters), "utf8").toString("base64"),
      },
    });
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
  const thumbnailRoot = path.join(stateRoot, "theme-thumbnails");
  const cacheRoot = path.join(thumbnailRoot, CACHE_VERSION);
  const thumbnailScript = path.join(skillRoot, "scripts", "theme-thumbnail-windows.ps1");
  const switchScript = path.join(skillRoot, "scripts", "theme-switch-windows.ps1");
  const cacheWork = new Map();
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

  async function ensurePlainDirectory(directory) {
    try {
      await fs.mkdir(directory);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }
    const directoryStat = await fs.lstat(directory);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
      throw new Error("Theme thumbnail cache directory is unsafe");
    }
  }

  async function ensureOwnedCacheDirectory(themeId, appearance) {
    await ensurePlainDirectory(thumbnailRoot);
    await ensurePlainDirectory(cacheRoot);
    const ownerId = createHash("sha256").update(themeId).digest("hex");
    const ownerRoot = path.join(cacheRoot, ownerId);
    await ensurePlainDirectory(ownerRoot);
    const ownedAppearanceRoot = path.join(ownerRoot, appearance);
    await ensurePlainDirectory(ownedAppearanceRoot);
    return ownedAppearanceRoot;
  }

  async function pruneOwnedCacheFiles(ownedRoot, keepFileName) {
    const entries = await fs.readdir(ownedRoot, { withFileTypes: true });
    await Promise.all(entries.map(async (entry) => {
      if (entry.name === keepFileName || !CACHE_FILE_PATTERN.test(entry.name) ||
          !entry.isFile() || entry.isSymbolicLink()) return;
      await fs.rm(path.join(ownedRoot, entry.name), { force: true });
    }));
  }

  async function cacheThumbnail(themeId, appearance, source) {
    const imageStat = source.imageStat ?? await fs.stat(source.imagePath);
    if (!imageStat.isFile()) throw new Error("Thumbnail source is not a file");
    const fingerprint = thumbnailFingerprint(themeId, appearance, imageStat);
    const cacheFileName = `${fingerprint}.jpg`;

    if (!cacheWork.has(fingerprint)) {
      let work;
      work = (async () => {
        const ownedRoot = await ensureOwnedCacheDirectory(themeId, appearance);
        const outputPath = path.join(ownedRoot, cacheFileName);
        let bytes = null;
        try {
          const outputStat = await fs.lstat(outputPath);
          if (!outputStat.isFile() || outputStat.isSymbolicLink()) {
            throw new Error("Theme thumbnail cache file is unsafe");
          }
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
          const outputStat = await fs.lstat(outputPath);
          if (!outputStat.isFile() || outputStat.isSymbolicLink()) {
            throw new Error("Thumbnail helper produced an unsafe file");
          }
          bytes = await fs.readFile(outputPath);
          const metadata = readImageMetadata(bytes, ".jpg");
          if (!metadata || metadata.width !== THUMBNAIL_WIDTH || metadata.height !== THUMBNAIL_HEIGHT) {
            await fs.rm(outputPath, { force: true });
            throw new Error("Thumbnail helper produced an invalid image");
          }
        }
        await pruneOwnedCacheFiles(ownedRoot, cacheFileName);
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
  }

  return { list, switchTheme, dispose };
}
