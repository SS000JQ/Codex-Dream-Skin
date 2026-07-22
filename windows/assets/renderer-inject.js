((cssText, rawArtDataUrls, rawConfig) => {
  const STATE_KEY = "__CODEX_DREAM_SKIN_STATE__";
  const STYLE_ID = "codex-dream-skin-style";
  const CHROME_ID = "codex-dream-skin-chrome";
  const THEME_SWITCHER_ID = "codex-dream-theme-switcher";
  const THEME_MENU_ID = "codex-dream-theme-menu";
  const ROOT_CLASSES = [
    "codex-dream-skin",
    "dream-theme-light",
    "dream-theme-dark",
    "dream-art-wide",
    "dream-art-standard",
    "dream-focus-left",
    "dream-focus-center",
    "dream-focus-right",
    "dream-safe-left",
    "dream-safe-center",
    "dream-safe-right",
    "dream-safe-none",
    "dream-task-ambient",
    "dream-task-banner",
    "dream-task-off",
    "dream-art-has-home-light",
    "dream-art-has-home-dark",
    "dream-art-has-task-ambient",
    "dream-scene-home-light",
    "dream-scene-home-dark",
    "dream-scene-task",
  ];
  const ROOT_PROPERTIES = [
    "--dream-art",
    "--dream-art-position",
    "--dream-focus-x",
    "--dream-focus-y",
    "--dream-accent",
    "--dream-accent-ink",
    "--dream-image-luma",
    "--dream-secondary",
    "--dream-dark-surface",
    "--dream-light-surface",
    "--dream-highlight",
    "--dream-spark",
  ];
  const HOME_UTILITY_CLASS = "dream-home-utility";
  const installToken = {};
  let samplingNativeShell = false;
  let observer = null;
  let themeCatalog = { activeThemeId: null, themes: [] };
  let pendingRequestId = null;
  let themeMenuOpen = false;
  let themeMenuError = "";
  let themeCloseTimer = null;
  let themeRequestCounter = 0;
  window.__CODEX_DREAM_SKIN_DISABLED__ = false;

  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, Number(value)));
  const luminance = (red, green, blue) => {
    const linear = [red, green, blue].map((value) => {
      const channel = value / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
  };
  const defaultProfile = {
    appearance: "dark",
    accent: [108, 131, 142],
    focusX: .5,
    focusY: .5,
    aspect: 1.6,
    luma: .32,
    safeArea: "center",
  };

  const normalizeConfig = (value) => {
    const config = value && typeof value === "object" ? value : {};
    const art = config.art && typeof config.art === "object" ? config.art : {};
    const hasNumber = (candidate) =>
      (typeof candidate === "number" || (typeof candidate === "string" && candidate.trim() !== "")) &&
      Number.isFinite(Number(candidate));
    const requestedAccent = typeof config?.palette?.accent === "string"
      ? config.palette.accent.trim()
      : "";
    const colorPattern = /^(?:#[\da-f]{3,8}|(?:rgb|hsl|oklch|oklab)\([^;{}]{1,96}\))$/i;
    const rawColors = config.colors && typeof config.colors === "object" ? config.colors : {};
    const colors = {};
    for (const key of ["accent", "secondary", "darkSurface", "lightSurface", "highlight", "spark"]) {
      const candidate = typeof rawColors[key] === "string" ? rawColors[key].trim() : "";
      if (colorPattern.test(candidate)) colors[key] = candidate;
    }
    const safeAccent = colors.accent || (colorPattern.test(requestedAccent) ? requestedAccent : null);
    const appearance = ["auto", "light", "dark"].includes(config.appearance)
      ? config.appearance
      : "auto";
    const safeArea = ["auto", "left", "right", "center", "none"].includes(art.safeArea)
      ? art.safeArea
      : "auto";
    const taskMode = ["auto", "ambient", "banner", "off"].includes(art.taskMode)
      ? art.taskMode
      : "auto";
    const metadataRatio = Number(config?.artMetadata?.ratio);
    return {
      appearance,
      safeArea,
      taskMode,
      focusX: hasNumber(art.focusX) ? clamp(art.focusX) : null,
      focusY: hasNumber(art.focusY) ? clamp(art.focusY) : null,
      accent: safeAccent,
      colors,
      initialAspect: Number.isFinite(metadataRatio) && metadataRatio > 0 ? metadataRatio : null,
      adaptiveArtKeys: ["homeLight", "homeDark", "taskAmbient"]
        .filter((key) => typeof art[key] === "string" && art[key].trim() !== ""),
    };
  };

  const previous = window[STATE_KEY];
  previous?.destroyThemeSwitcher?.();
  if (previous?.observer) previous.observer.disconnect();
  if (previous?.timer) clearInterval(previous.timer);
  if (previous?.scheduler?.timeout) clearTimeout(previous.scheduler.timeout);
  if (previous?.artUrls) {
    for (const url of new Set(Object.values(previous.artUrls))) URL.revokeObjectURL(url);
  } else if (previous?.artUrl) URL.revokeObjectURL(previous.artUrl);
  const decodeArt = (artDataUrl) => {
    if (typeof artDataUrl !== "string" || !/^data:image\/[\w.+-]+(?:;[^,]*)?;base64,/i.test(artDataUrl)) return null;
    const comma = artDataUrl.indexOf(",");
    let binary;
    try { binary = atob(artDataUrl.slice(comma + 1)); } catch { return null; }
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const mime = /^data:([^;,]+)/.exec(artDataUrl)?.[1] || "image/png";
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  };
  const normalizedArtDataUrls = typeof rawArtDataUrls === "string"
    ? { background: rawArtDataUrls }
    : rawArtDataUrls && typeof rawArtDataUrls === "object" ? rawArtDataUrls : {};
  const artUrls = {};
  const decodedByDataUrl = new Map();
  for (const key of ["background", "homeLight", "homeDark", "taskAmbient"]) {
    const value = normalizedArtDataUrls[key];
    let url = typeof value === "string" ? decodedByDataUrl.get(value) : null;
    if (!url) {
      url = decodeArt(value);
      if (url) decodedByDataUrl.set(value, url);
    }
    if (url) artUrls[key] = url;
  }
  const artUrl = artUrls.background || Object.values(artUrls)[0] || null;
  const config = normalizeConfig(rawConfig);
  const sceneCapabilities = {
    homeLight: config.adaptiveArtKeys.includes("homeLight") && Boolean(artUrls.homeLight),
    homeDark: config.adaptiveArtKeys.includes("homeDark") && Boolean(artUrls.homeDark),
    taskAmbient: config.adaptiveArtKeys.includes("taskAmbient") && Boolean(artUrls.taskAmbient),
  };
  let profile = {
    ...defaultProfile,
    aspect: config.initialAspect ?? defaultProfile.aspect,
  };
  const existingStyle = document.getElementById(STYLE_ID);
  if (existingStyle) {
    existingStyle.textContent = cssText;
    existingStyle.dataset.dreamVersion = "3";
  }

  const analyzeArt = () => new Promise((resolve) => {
    if (typeof Image !== "function") {
      resolve(defaultProfile);
      return;
    }
    const image = new Image();
    image.onload = () => {
      try {
        const width = 48;
        const height = Math.max(12, Math.round(width * image.naturalHeight / image.naturalWidth));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext?.("2d", { willReadFrequently: true });
        if (!context) throw new Error("Canvas is unavailable");
        context.drawImage(image, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height).data;
        let count = 0;
        let totalRed = 0;
        let totalGreen = 0;
        let totalBlue = 0;
        let totalBrightness = 0;
        const samples = [];
        const sampleMap = new Array(width * height);
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (pixels[offset + 3] < 96) continue;
          const red = pixels[offset];
          const green = pixels[offset + 1];
          const blue = pixels[offset + 2];
          const light = (.2126 * red + .7152 * green + .0722 * blue) / 255;
          const sample = { red, green, blue, light, index: offset / 4 };
          samples.push(sample);
          sampleMap[sample.index] = sample;
          totalRed += red;
          totalGreen += green;
          totalBlue += blue;
          totalBrightness += light;
          count += 1;
        }
        if (!count) throw new Error("Image contains no opaque pixels");
        const average = [totalRed / count, totalGreen / count, totalBlue / count];
        const averageBrightness = totalBrightness / count;
        const information = (start, end) => {
          let total = 0;
          let totalSquared = 0;
          let edges = 0;
          let edgeCount = 0;
          let sampleCount = 0;
          for (let y = 0; y < height; y += 1) {
            for (let x = start; x < end; x += 1) {
              const sample = sampleMap[y * width + x];
              if (!sample) continue;
              total += sample.light;
              totalSquared += sample.light * sample.light;
              sampleCount += 1;
              const previousSample = x > start ? sampleMap[y * width + x - 1] : null;
              const above = y > 0 ? sampleMap[(y - 1) * width + x] : null;
              if (previousSample) { edges += Math.abs(sample.light - previousSample.light); edgeCount += 1; }
              if (above) { edges += Math.abs(sample.light - above.light); edgeCount += 1; }
            }
          }
          const mean = sampleCount ? total / sampleCount : 0;
          const variance = sampleCount ? Math.max(0, totalSquared / sampleCount - mean * mean) : 1;
          return Math.sqrt(variance) * .58 + (edgeCount ? edges / edgeCount : 1) * .42;
        };
        const zoneWidth = Math.max(1, Math.floor(width * .38));
        const leftInformation = information(0, zoneWidth);
        const rightInformation = information(width - zoneWidth, width);
        let safeArea = "center";
        if (leftInformation < rightInformation * .86) safeArea = "left";
        else if (rightInformation < leftInformation * .86) safeArea = "right";
        let focusWeight = 0;
        let focusX = 0;
        let focusY = 0;
        let accentWeight = 0;
        let accent = [0, 0, 0];
        for (const sample of samples) {
          const x = sample.index % width;
          const y = Math.floor(sample.index / width);
          const difference = Math.sqrt(
            (sample.red - average[0]) ** 2 +
            (sample.green - average[1]) ** 2 +
            (sample.blue - average[2]) ** 2,
          ) / 441.7;
          const saliency = .03 + difference ** 1.35;
          focusX += (x / Math.max(1, width - 1)) * saliency;
          focusY += (y / Math.max(1, height - 1)) * saliency;
          focusWeight += saliency;
          const max = Math.max(sample.red, sample.green, sample.blue);
          const min = Math.min(sample.red, sample.green, sample.blue);
          const saturation = max ? (max - min) / max : 0;
          const usableLight = 1 - Math.min(1, Math.abs(sample.light - .46) / .54);
          const weight = saturation ** 2 * (.15 + usableLight);
          accent[0] += sample.red * weight;
          accent[1] += sample.green * weight;
          accent[2] += sample.blue * weight;
          accentWeight += weight;
        }
        const resolvedAccent = accentWeight > 1
          ? accent.map((channel) => Math.round(channel / accentWeight))
          : average.map((channel) => Math.round(channel));
        let resolvedFocusX = clamp(focusX / focusWeight);
        if (safeArea === "left") resolvedFocusX = Math.max(.64, resolvedFocusX);
        if (safeArea === "right") resolvedFocusX = Math.min(.36, resolvedFocusX);
        resolve({
          appearance: averageBrightness >= .58 ? "light" : "dark",
          accent: resolvedAccent,
          focusX: resolvedFocusX,
          focusY: clamp(focusY / focusWeight),
          aspect: image.naturalWidth / Math.max(1, image.naturalHeight),
          luma: clamp(averageBrightness),
          safeArea,
        });
      } catch {
        resolve(defaultProfile);
      }
    };
    image.onerror = () => resolve(defaultProfile);
    if (!artUrl) { resolve(defaultProfile); return; }
    image.src = artUrl;
  });

  const detectShellAppearance = () => {
    const root = document.documentElement;
    const body = document.body;
    const classes = `${root?.className || ""} ${body?.className || ""}`
      .toLowerCase()
      .replace(/\bdream-theme-(?:dark|light)\b/g, "");
    if (/\b(dark|electron-dark|theme-dark|appearance-dark)\b/.test(classes)) return "dark";
    if (/\b(light|electron-light|theme-light|appearance-light)\b/.test(classes)) return "light";

    const dataTheme = (
      root?.getAttribute?.("data-theme") ||
      root?.getAttribute?.("data-appearance") ||
      root?.getAttribute?.("data-color-mode") ||
      body?.getAttribute?.("data-theme") ||
      body?.getAttribute?.("data-appearance") ||
      ""
    ).toLowerCase();
    if (dataTheme.includes("dark")) return "dark";
    if (dataTheme.includes("light")) return "light";

    try {
      const hadSkin = root?.classList?.contains?.("codex-dream-skin");
      const savedSkinClasses = hadSkin
        ? ROOT_CLASSES.filter((className) => root.classList.contains(className))
        : [];
      samplingNativeShell = true;
      if (hadSkin) root.classList.remove(...ROOT_CLASSES);
      try {
        const colorScheme = getComputedStyle(root).colorScheme || "";
        if (colorScheme.includes("dark") && !colorScheme.includes("light")) return "dark";
        if (colorScheme.includes("light") && !colorScheme.includes("dark")) return "light";
      } finally {
        if (hadSkin) root.classList.add(...savedSkinClasses);
        observer?.takeRecords?.();
        samplingNativeShell = false;
      }
    } catch {
      samplingNativeShell = false;
    }
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch {}
    return "light";
  };

  const currentTheme = () => themeCatalog.themes.find((theme) =>
    theme.id === themeCatalog.activeThemeId || theme.active) || null;

  const createSvgElement = (tagName, attributes = {}) => {
    const node = document.createElementNS?.("http://www.w3.org/2000/svg", tagName) ||
      document.createElement(tagName);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  };

  const createSparkleIcon = () => {
    const svg = createSvgElement("svg", {
      viewBox: "0 0 24 24",
      width: "18",
      height: "18",
      fill: "none",
      "aria-hidden": "true",
    });
    svg.classList.add("dream-theme-switcher-sparkle");
    svg.appendChild(createSvgElement("path", {
      d: "M12 2.5c.55 4.5 2.8 6.75 7.3 7.3-4.5.55-6.75 2.8-7.3 7.3-.55-4.5-2.8-6.75-7.3-7.3C9.2 9.25 11.45 7 12 2.5Z",
      stroke: "currentColor",
      "stroke-width": "1.55",
      "stroke-linejoin": "round",
    }));
    svg.appendChild(createSvgElement("path", {
      d: "M19 16.2c.22 1.75 1.1 2.63 2.85 2.85-1.75.22-2.63 1.1-2.85 2.85-.22-1.75-1.1-2.63-2.85-2.85 1.75-.22 2.63-1.1 2.85-2.85Z",
      fill: "currentColor",
    }));
    return svg;
  };

  const isVisibleHelpControl = (node) => {
    if (!/^(?:help|帮助)$/i.test(node?.textContent?.trim?.() || "")) return false;
    const rect = node.getBoundingClientRect?.();
    return !rect || (rect.width > 0 && rect.height > 0 && rect.bottom >= 0 && rect.right >= 0);
  };

  const findHelpPlacement = () => {
    const controls = document.querySelectorAll('button, [role="button"], [role="menuitem"]');
    const help = [...controls].find(isVisibleHelpControl);
    if (!help) return { toolbar: null, helpRect: null };
    const helpRect = help.getBoundingClientRect?.();
    let candidate = help.parentElement;
    while (candidate && candidate !== document.body && candidate !== document.documentElement) {
      const rect = candidate.getBoundingClientRect?.();
      const safeRight = rect ? Math.min(rect.right, window.innerWidth - 152) : 0;
      const credibleTopToolbar = rect && helpRect &&
        rect.top >= -4 && rect.top <= 12 && rect.bottom <= 64 &&
        rect.height >= 28 && rect.height <= 56 && rect.width >= 320 &&
        rect.left <= helpRect.left && rect.right >= helpRect.right &&
        safeRight - helpRect.right >= 250;
      if (credibleTopToolbar) {
        return { toolbar: candidate, helpRect };
      }
      candidate = candidate.parentElement;
    }
    return { toolbar: null, helpRect };
  };

  const removeOutsideThemeListener = () => {
    const state = window[STATE_KEY];
    if (!state?.outsideThemePointerHandler) return;
    document.removeEventListener("pointerdown", state.outsideThemePointerHandler);
    state.outsideThemePointerHandler = null;
  };

  const removeThemeResizeListener = () => {
    const state = window[STATE_KEY];
    if (!state?.themeResizeHandler) return;
    window.removeEventListener("resize", state.themeResizeHandler);
    state.themeResizeHandler = null;
  };

  const clearThemeCloseTimer = () => {
    if (!themeCloseTimer) return;
    clearTimeout(themeCloseTimer);
    themeCloseTimer = null;
  };

  const closeThemeMenu = () => {
    clearThemeCloseTimer();
    themeMenuOpen = false;
    document.getElementById(THEME_MENU_ID)?.remove();
    const capsule = document.getElementById(THEME_SWITCHER_ID);
    capsule?.setAttribute("aria-expanded", "false");
    removeOutsideThemeListener();
    return true;
  };

  const updateThemeCapsule = () => {
    const capsule = document.getElementById(THEME_SWITCHER_ID);
    if (!capsule) return;
    const selected = currentTheme();
    const name = selected?.name || "Themes";
    const label = capsule.querySelector?.(".dream-theme-switcher-label");
    if (label) label.textContent = name;
    capsule.setAttribute("aria-label", `Switch theme. Current theme: ${name}`);
    const forcedCompact = capsule.dataset.dreamForceCompact === "true";
    capsule.classList.toggle("dream-theme-switcher-compact", forcedCompact || window.innerWidth < 900);
  };

  const positionFallbackCapsule = (capsule, helpRect) => {
    capsule.classList.add("dream-theme-switcher-fallback");
    capsule.style.left = "";
    capsule.style.right = "152px";
    capsule.dataset.dreamForceCompact = helpRect ? "true" : "false";
    if (!helpRect) return true;

    const viewportWidth = Number(window.innerWidth) || 0;
    const controlsLeft = viewportWidth - 152;
    const compactWidth = 34;
    const gap = 8;
    const rightSlotLeft = controlsLeft - compactWidth;
    if (rightSlotLeft >= helpRect.right + gap) return true;

    const leftSlot = helpRect.left - gap - compactWidth;
    if (leftSlot >= 12) {
      capsule.style.left = `${leftSlot}px`;
      capsule.style.right = "auto";
      return true;
    }
    return false;
  };

  const renderThemeMenu = () => {
    if (!themeMenuOpen) return;
    document.getElementById(THEME_MENU_ID)?.remove();
    const capsule = document.getElementById(THEME_SWITCHER_ID);
    if (!capsule) {
      closeThemeMenu();
      return;
    }

    const menu = document.createElement("div");
    menu.id = THEME_MENU_ID;
    menu.setAttribute("role", "dialog");
    menu.setAttribute("aria-modal", "false");
    menu.setAttribute("aria-label", "Dream Skin themes");
    const capsuleRect = capsule.getBoundingClientRect?.() || { left: 0, right: 0, bottom: 36 };
    const viewportWidth = Math.max(24, Number(window.innerWidth) || 0);
    const menuWidth = Math.min(300, viewportWidth - 24);
    const preferredLeft = (Number(capsuleRect.right) || viewportWidth - 152) - menuWidth;
    const left = Math.min(viewportWidth - 12 - menuWidth, Math.max(12, preferredLeft));
    const top = Math.max(42, Math.min(window.innerHeight - 80, (capsuleRect.bottom || 36) + 6));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    if (themeMenuError) {
      const error = document.createElement("div");
      error.classList.add("dream-theme-error");
      error.setAttribute("role", "status");
      error.textContent = themeMenuError;
      menu.appendChild(error);
    }

    const grid = document.createElement("div");
    grid.classList.add("dream-theme-grid");
    grid.setAttribute("role", "list");
    for (const theme of themeCatalog.themes) {
      if (!theme || typeof theme.id !== "string" || typeof theme.name !== "string") continue;
      const item = document.createElement("div");
      item.classList.add("dream-theme-grid-item");
      item.setAttribute("role", "listitem");
      const card = document.createElement("button");
      card.classList.add("dream-theme-card");
      card.setAttribute("type", "button");
      card.dataset.themeId = theme.id;
      const isCurrent = theme.id === themeCatalog.activeThemeId || theme.active === true;
      card.setAttribute("aria-current", isCurrent ? "true" : "false");
      card.setAttribute("aria-label", `${theme.name}${isCurrent ? ", current theme" : ""}`);
      if (typeof theme.accent === "string") card.style.setProperty("--dream-theme-card-accent", theme.accent);
      const unavailable = theme.available !== true;
      if (unavailable || pendingRequestId) card.setAttribute("disabled", "");

      if (typeof theme.thumbnailDataUrl === "string" &&
          /^data:image\/[\w.+-]+(?:;[^,]*)?;base64,/i.test(theme.thumbnailDataUrl)) {
        const image = document.createElement("img");
        image.classList.add("dream-theme-card-image");
        image.setAttribute("src", theme.thumbnailDataUrl);
        image.setAttribute("alt", `${theme.name} theme preview`);
        image.setAttribute("loading", "lazy");
        image.setAttribute("draggable", "false");
        card.appendChild(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.classList.add("dream-theme-card-image", "dream-theme-card-placeholder");
        placeholder.setAttribute("aria-hidden", "true");
        card.appendChild(placeholder);
      }

      const name = document.createElement("span");
      name.classList.add("dream-theme-card-name");
      name.textContent = theme.name;
      card.appendChild(name);
      if (unavailable || isCurrent) {
        const status = document.createElement("span");
        status.classList.add("dream-theme-card-status");
        status.textContent = unavailable ? (theme.error || "Unavailable") : "Current";
        card.appendChild(status);
      }
      card.addEventListener("pointerenter", () => card.classList.add("dream-theme-card-hover"));
      card.addEventListener("pointerleave", () => card.classList.remove("dream-theme-card-hover"));
      card.addEventListener("click", () => {
        if (pendingRequestId || unavailable) return;
        const binding = window.__codexDreamSkinThemeSwitch;
        if (typeof binding !== "function") {
          themeMenuError = "Theme switching is unavailable";
          renderThemeMenu();
          return;
        }
        const requestId = `theme-${Date.now()}-${++themeRequestCounter}`;
        const request = { action: "switchTheme", requestId, themeId: theme.id };
        pendingRequestId = requestId;
        themeMenuError = "";
        renderThemeMenu();
        try {
          binding(JSON.stringify(request));
        } catch {
          pendingRequestId = null;
          themeMenuError = "Theme switch failed";
          renderThemeMenu();
        }
      });
      item.appendChild(card);
      grid.appendChild(item);
    }
    menu.appendChild(grid);
    document.body.appendChild(menu);
  };

  const openThemeMenu = () => {
    const capsule = document.getElementById(THEME_SWITCHER_ID);
    if (!capsule || themeMenuOpen) return Boolean(capsule);
    clearThemeCloseTimer();
    themeMenuOpen = true;
    themeMenuError = "";
    capsule.setAttribute("aria-expanded", "true");
    renderThemeMenu();
    const state = window[STATE_KEY];
    if (state && !state.outsideThemePointerHandler) {
      state.outsideThemePointerHandler = (event) => {
        const activeCapsule = document.getElementById(THEME_SWITCHER_ID);
        const activeMenu = document.getElementById(THEME_MENU_ID);
        if (activeCapsule?.contains?.(event.target) || activeMenu?.contains?.(event.target)) return;
        closeThemeMenu();
      };
      document.addEventListener("pointerdown", state.outsideThemePointerHandler);
    }
    return true;
  };

  const setThemeCatalog = (value) => {
    if (!value || !Array.isArray(value.themes)) return false;
    themeCatalog = {
      activeThemeId: typeof value.activeThemeId === "string" ? value.activeThemeId : null,
      themes: value.themes.slice(),
    };
    updateThemeCapsule();
    renderThemeMenu();
    return true;
  };

  const resolveThemeSwitch = (result) => {
    if (!result || typeof result !== "object" || result.requestId !== pendingRequestId) return false;
    pendingRequestId = null;
    if (result.ok === true && typeof result.themeId === "string") {
      themeCatalog = {
        activeThemeId: result.themeId,
        themes: themeCatalog.themes.map((theme) => ({
          ...theme,
          active: theme.id === result.themeId,
          name: theme.id === result.themeId && typeof result.name === "string" ? result.name : theme.name,
        })),
      };
      themeMenuError = "";
      updateThemeCapsule();
      renderThemeMenu();
      themeCloseTimer = setTimeout(() => {
        themeCloseTimer = null;
        closeThemeMenu();
      }, 500);
      return true;
    }
    themeMenuError = typeof result.message === "string" && result.message ? result.message : "Theme switch failed";
    renderThemeMenu();
    return false;
  };

  const ensureThemeSwitcher = () => {
    let capsule = document.getElementById(THEME_SWITCHER_ID);
    const placement = findHelpPlacement();
    const toolbar = placement.toolbar;
    const parent = toolbar || document.body;
    if (!capsule || capsule.parentElement !== parent) {
      capsule?.remove();
      capsule = document.createElement("button");
      capsule.id = THEME_SWITCHER_ID;
      capsule.setAttribute("type", "button");
      capsule.setAttribute("aria-haspopup", "dialog");
      capsule.setAttribute("aria-expanded", themeMenuOpen ? "true" : "false");
      capsule.appendChild(createSparkleIcon());
      const label = document.createElement("span");
      label.classList.add("dream-theme-switcher-label");
      capsule.appendChild(label);
      const chevron = createSvgElement("svg", {
        viewBox: "0 0 12 8",
        width: "12",
        height: "8",
        fill: "none",
        "aria-hidden": "true",
      });
      chevron.classList.add("dream-theme-switcher-chevron");
      chevron.appendChild(createSvgElement("path", {
        d: "m1.5 1.5 4.5 4 4.5-4",
        stroke: "currentColor",
        "stroke-width": "1.5",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }));
      capsule.appendChild(chevron);
      capsule.addEventListener("click", () => {
        if (themeMenuOpen) closeThemeMenu();
        else openThemeMenu();
      });
      parent.appendChild(capsule);
    }
    if (!toolbar && !positionFallbackCapsule(capsule, placement.helpRect)) {
      capsule.remove();
      closeThemeMenu();
      return;
    }
    updateThemeCapsule();
    const state = window[STATE_KEY];
    if (state && !state.themeResizeHandler) {
      state.themeResizeHandler = () => {
        ensureThemeSwitcher();
        renderThemeMenu();
      };
      window.addEventListener("resize", state.themeResizeHandler);
    }
  };

  const removeThemeSwitcherDom = () => {
    closeThemeMenu();
    document.getElementById(THEME_SWITCHER_ID)?.remove();
  };

  const destroyThemeSwitcher = () => {
    removeThemeSwitcherDom();
    removeThemeResizeListener();
    pendingRequestId = null;
    themeCatalog = { activeThemeId: null, themes: [] };
    const state = window[STATE_KEY];
    if (!state || state.installToken !== installToken) return;
    for (const key of [
      "setThemeCatalog", "resolveThemeSwitch", "openThemeMenu", "closeThemeMenu",
      "destroyThemeSwitcher", "outsideThemePointerHandler", "themeResizeHandler",
    ]) delete state[key];
  };

  const clearSkinDom = () => {
    removeThemeSwitcherDom();
    const root = document.documentElement;
    root?.classList.remove(...ROOT_CLASSES);
    for (const property of ROOT_PROPERTIES) root?.style.removeProperty(property);
    document.querySelectorAll(".dream-home").forEach((node) => node.classList.remove("dream-home"));
    document.querySelectorAll(".dream-task").forEach((node) => node.classList.remove("dream-task"));
    document.querySelectorAll(".dream-home-shell").forEach((node) => node.classList.remove("dream-home-shell"));
    document.querySelectorAll(`.${HOME_UTILITY_CLASS}`).forEach((node) => node.classList.remove(HOME_UTILITY_CLASS));
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(CHROME_ID)?.remove();
    const state = window[STATE_KEY];
    if (state?.installToken === installToken) state.currentArtUrl = null;
  };

  const selectScene = (home, appearance) => home
    ? appearance === "light" ? "homeLight" : "homeDark"
    : "taskAmbient";

  const applyProfile = (root, home) => {
    const focusX = config.focusX ?? profile.focusX;
    const focusY = config.focusY ?? profile.focusY;
    const appearance = config.appearance === "auto" ? detectShellAppearance() : config.appearance;
    const focus = focusX < .4 ? "left" : focusX > .6 ? "right" : "center";
    const safeArea = config.safeArea === "auto" ? (profile.safeArea ||
      (focus === "left" ? "right" : focus === "right" ? "left" : "center")) : config.safeArea;
    const taskMode = config.taskMode === "auto"
      ? profile.aspect >= 2.25 ? "banner" : "ambient"
      : config.taskMode;
    const accent = config.accent || `rgb(${profile.accent.join(" ")})`;
    const accentInk = luminance(...profile.accent) > .42 ? "rgb(26 24 28)" : "rgb(250 248 251)";
    const scene = selectScene(home, appearance);
    const sceneClass = scene === "homeLight" ? "dream-scene-home-light"
      : scene === "homeDark" ? "dream-scene-home-dark" : "dream-scene-task";
    const selectedArtUrl = artUrls[scene] || artUrls.background || artUrl;
    root.classList.toggle("dream-theme-light", appearance === "light");
    root.classList.toggle("dream-theme-dark", appearance === "dark");
    root.classList.toggle("dream-art-wide", profile.aspect >= 1.75);
    root.classList.toggle("dream-art-standard", profile.aspect < 1.75);
    root.classList.toggle("dream-art-has-home-light", sceneCapabilities.homeLight);
    root.classList.toggle("dream-art-has-home-dark", sceneCapabilities.homeDark);
    root.classList.toggle("dream-art-has-task-ambient", sceneCapabilities.taskAmbient);
    for (const value of ["left", "center", "right"]) {
      root.classList.toggle(`dream-focus-${value}`, focus === value);
    }
    for (const value of ["left", "center", "right", "none"]) {
      root.classList.toggle(`dream-safe-${value}`, safeArea === value);
    }
    for (const value of ["ambient", "banner", "off"]) {
      root.classList.toggle(`dream-task-${value}`, taskMode === value);
    }
    for (const value of ["dream-scene-home-light", "dream-scene-home-dark", "dream-scene-task"]) {
      root.classList.toggle(value, value === sceneClass);
    }
    const state = window[STATE_KEY];
    if (selectedArtUrl && state?.currentArtUrl !== selectedArtUrl) {
      root.style.setProperty("--dream-art", `url("${selectedArtUrl}")`);
      state.currentArtUrl = selectedArtUrl;
    } else if (!selectedArtUrl) {
      root.style.removeProperty("--dream-art");
      if (state) state.currentArtUrl = null;
    }
    if (state) state.currentScene = scene;
    root.style.setProperty("--dream-art-position", `${Math.round(focusX * 100)}% ${Math.round(focusY * 100)}%`);
    root.style.setProperty("--dream-focus-x", String(focusX));
    root.style.setProperty("--dream-focus-y", String(focusY));
    root.style.setProperty("--dream-accent", accent);
    const colorProperties = {
      secondary: "--dream-secondary",
      darkSurface: "--dream-dark-surface",
      lightSurface: "--dream-light-surface",
      highlight: "--dream-highlight",
      spark: "--dream-spark",
    };
    for (const [key, property] of Object.entries(colorProperties)) {
      if (config.colors[key]) root.style.setProperty(property, config.colors[key]);
      else root.style.removeProperty(property);
    }
    root.style.setProperty("--dream-accent-ink", accentInk);
    root.style.setProperty("--dream-image-luma", profile.luma.toFixed(3));
  };

  const ensure = () => {
    if (window.__CODEX_DREAM_SKIN_DISABLED__) return;
    const root = document.documentElement;
    if (!root || !document.body) return;

    const shellMain = document.querySelector("main.main-surface");
    const shellSidebar = document.querySelector("aside.app-shell-left-panel");
    if (!shellMain || !shellSidebar) {
      clearSkinDom();
      return;
    }

    root.classList.add("codex-dream-skin");

    const home = document.querySelector('[role="main"]:has([data-testid="home-icon"])');
    applyProfile(root, Boolean(home));

    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      (document.head || root).appendChild(style);
    }
    if (style.dataset.dreamVersion !== "3") {
      style.textContent = cssText;
      style.dataset.dreamVersion = "3";
    }

    for (const candidate of document.querySelectorAll('[role="main"]')) {
      candidate.classList.toggle("dream-home", candidate === home);
      candidate.classList.toggle("dream-task", candidate !== home);
    }
    const utilityBars = new Set(home ? home.querySelectorAll('[class*="_homeUtilityBar_"]') : []);
    for (const candidate of document.querySelectorAll(`.${HOME_UTILITY_CLASS}`)) {
      if (!utilityBars.has(candidate)) candidate.classList.remove(HOME_UTILITY_CLASS);
    }
    for (const candidate of utilityBars) candidate.classList.add(HOME_UTILITY_CLASS);
    shellMain.classList.toggle("dream-home-shell", Boolean(home));

    let chrome = document.getElementById(CHROME_ID);
    if (!chrome || chrome.parentElement !== document.body) {
      chrome?.remove();
      chrome = document.createElement("div");
      chrome.id = CHROME_ID;
      chrome.setAttribute("aria-hidden", "true");
      document.body.appendChild(chrome);
    }
    chrome.classList.toggle("dream-home-shell", Boolean(home));
    ensureThemeSwitcher();
  };

  const cleanup = () => {
    const state = window[STATE_KEY];
    if (state?.installToken !== installToken) return false;
    window.__CODEX_DREAM_SKIN_DISABLED__ = true;
    destroyThemeSwitcher();
    clearSkinDom();
    state?.observer?.disconnect();
    if (state?.timer) clearInterval(state.timer);
    if (state?.scheduler?.timeout) clearTimeout(state.scheduler.timeout);
    if (state?.artUrls) {
      for (const url of new Set(Object.values(state.artUrls))) URL.revokeObjectURL(url);
    } else if (state?.artUrl) URL.revokeObjectURL(state.artUrl);
    delete window[STATE_KEY];
    return true;
  };

  const scheduler = { timeout: null };
  const scheduleEnsure = () => {
    if (scheduler.timeout) clearTimeout(scheduler.timeout);
    scheduler.timeout = setTimeout(() => {
      scheduler.timeout = null;
      ensure();
    }, 180);
  };
  observer = new MutationObserver(() => {
    if (samplingNativeShell) return;
    scheduleEnsure();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "data-theme", "data-appearance", "data-color-mode"],
  });
  const timer = setInterval(ensure, 5000);
  window[STATE_KEY] = {
    ensure, cleanup, observer, timer, scheduler, artUrl, artUrls, currentArtUrl: null,
    currentScene: null, profile, config, installToken, version: "1.2.0",
    setThemeCatalog, resolveThemeSwitch, openThemeMenu, closeThemeMenu, destroyThemeSwitcher,
    outsideThemePointerHandler: null, themeResizeHandler: null,
    get pendingRequestId() { return pendingRequestId; },
  };
  ensure();
  analyzeArt().then((result) => {
    const state = window[STATE_KEY];
    if (state?.installToken !== installToken || window.__CODEX_DREAM_SKIN_DISABLED__) return;
    profile = result;
    state.profile = result;
    ensure();
  });
  return { installed: true, version: "1.2.0", adaptive: true };
})(__DREAM_CSS_JSON__, __DREAM_ART_JSON__, __DREAM_THEME_JSON__)
