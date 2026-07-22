[CmdletBinding()]
param(
  [int]$Port = 9335,
  [string]$ScreenshotPath
)

$ErrorActionPreference = 'Stop'
$PortExplicit = $PSBoundParameters.ContainsKey('Port')
$injector = Join-Path $PSScriptRoot 'injector.mjs'
. (Join-Path $PSScriptRoot 'common-windows.ps1')

$operationLock = Enter-DreamSkinOperationLock
$verifyExitCode = 1
try {
  $StatePath = Join-Path $env:LOCALAPPDATA 'CodexDreamSkin\state.json'
  $state = Read-DreamSkinState -Path $StatePath
  if (-not $PortExplicit -and $null -ne $state -and $state.port) { $Port = [int]$state.port }
  Assert-DreamSkinPort -Port $Port
  $node = Get-DreamSkinNodeRuntime
  $currentCodex = Get-DreamSkinCodexInstall
  $codex = $currentCodex
  $cdpIdentity = Get-DreamSkinVerifiedCdpIdentity -Port $Port -Codex $codex
  if ($null -eq $cdpIdentity -and $null -ne $state) {
    $savedCodex = Get-DreamSkinCodexInstallFromState -State $state
    if ($null -ne $savedCodex -and
      -not (Test-DreamSkinPathEqual -Left $savedCodex.Executable -Right $currentCodex.Executable)) {
      $savedIdentity = Get-DreamSkinVerifiedCdpIdentity -Port $Port -Codex $savedCodex
      if ($null -ne $savedIdentity) {
        $codex = $savedCodex
        $cdpIdentity = $savedIdentity
      }
    }
  }
  if ($null -eq $cdpIdentity) {
    throw "No verified Codex CDP endpoint is active on loopback port $Port."
  }
  if ($null -ne $state -and $state.browserId -and "$($state.browserId)" -cne $cdpIdentity.BrowserId) {
    throw 'The active CDP browser does not match the saved Dream Skin session; state was preserved.'
  }

  $arguments = @($injector, '--verify', '--port', "$Port", '--browser-id', $cdpIdentity.BrowserId,
    '--timeout-ms', '30000')
  if ($ScreenshotPath) { $arguments += @('--screenshot', $ScreenshotPath) }
  $verificationOutput = @(& $node.Path @arguments)
  $verifyExitCode = $LASTEXITCODE
  $verification = $null
  $verificationStructured = $false
  try {
    $candidate = ($verificationOutput -join "`n") | ConvertFrom-Json
    $candidateTargets = @($candidate.targets)
    $validatedTargetIds = New-Object 'System.Collections.Generic.List[string]'
    $verificationStructured = $null -ne $candidate -and $candidate.mode -ceq 'verify' -and
      $candidate.targets -is [System.Array] -and $candidateTargets.Count -gt 0
    if ($verificationStructured) {
      foreach ($candidateTarget in $candidateTargets) {
        $candidateId = "$($candidateTarget.targetId)"
        if ($null -eq $candidateTarget -or $candidateId -cnotmatch '^[A-Za-z0-9._-]{1,200}$' -or
          $validatedTargetIds.Contains($candidateId) -or $null -eq $candidateTarget.result -or
          -not ($candidateTarget.result.PSObject.Properties.Name -ccontains 'pass') -or
          -not ($candidateTarget.result.pass -is [bool])) {
          $verificationStructured = $false
          break
        }
        $validatedTargetIds.Add($candidateId)
      }
    }
    if ($verificationStructured) { $verification = $candidate }
  } catch {
    $verificationStructured = $false
  }
  if (-not $verificationStructured) {
    $verificationOutput | ForEach-Object { Write-Output $_ }
    if ($verifyExitCode -eq 0) { $verifyExitCode = 2 }
  } else {
    $targetIds = @($verification.targets | ForEach-Object { "$($_.targetId)" })
    $themeSwitcherProbe = @'
const probeArguments = process.argv[1]?.startsWith("data:text/javascript;base64,")
  ? process.argv.slice(2) : process.argv.slice(1);
const [portValue, browserId, timeoutValue, ...targetIds] = probeArguments;
const port = Number(portValue);
const timeoutMs = Number(timeoutValue);
const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const idPattern = /^[A-Za-z0-9._-]{1,200}$/;

function validatedDebuggerUrl(value, expectedKind, expectedId) {
  const url = new URL(value);
  if (url.protocol !== "ws:" || !loopbackHosts.has(url.hostname) || Number(url.port) !== port ||
      url.username || url.password || url.search || url.hash ||
      url.pathname !== `/devtools/${expectedKind}/${expectedId}`) {
    throw new Error("Rejected an unexpected CDP WebSocket URL");
  }
  return url.href;
}

async function readJson(route) {
  const response = await fetch(`http://127.0.0.1:${port}${route}`, {
    signal: AbortSignal.timeout(Math.min(timeoutMs, 5000)),
  });
  if (!response.ok) throw new Error(`CDP discovery failed: ${response.status}`);
  return response.json();
}

async function evaluate(target, expression) {
  const debuggerUrl = validatedDebuggerUrl(target.webSocketDebuggerUrl, "page", target.id);
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(debuggerUrl);
    const timer = setTimeout(() => finish(new Error("Theme switcher probe timed out")), 5000);
    let complete = false;
    const finish = (error, value) => {
      if (complete) return;
      complete = true;
      clearTimeout(timer);
      try { socket.close(); } catch {}
      if (error) reject(error);
      else resolve(value);
    };
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, returnByValue: true, awaitPromise: true },
      }));
    }, { once: true });
    socket.addEventListener("message", (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.id !== 1) return;
      if (message.error || message.result?.exceptionDetails) {
        finish(new Error("Theme switcher runtime probe failed"));
        return;
      }
      finish(null, message.result?.result?.value ?? null);
    });
    socket.addEventListener("error", () => finish(new Error("Theme switcher CDP socket failed")), { once: true });
    socket.addEventListener("close", () => finish(new Error("Theme switcher CDP socket closed")), { once: true });
  });
}

const expression = `(() => {
  const markers = {
    shell: Boolean(document.querySelector("main.main-surface")),
    sidebar: Boolean(document.querySelector("aside.app-shell-left-panel")),
    composer: Boolean(document.querySelector(".composer-surface-chrome")),
    main: Boolean(document.querySelector('[role="main"]')),
  };
  const codexShellVerified = location.protocol === "app:" && markers.shell && markers.sidebar &&
    (markers.composer || markers.main);
  if (!codexShellVerified) {
    return {
      codexShellVerified: false,
      themeSwitcherPresent: false,
      themeSwitcherCompact: false,
      themeCardCount: 0,
      activeThemeId: null,
      themeSwitcherBindingReady: false,
    };
  }
  const state = window.__CODEX_DREAM_SKIN_STATE__;
  const capsule = document.getElementById("codex-dream-theme-switcher");
  const menuWasOpen = Boolean(document.getElementById("codex-dream-theme-menu"));
  if (capsule && !menuWasOpen && typeof state?.openThemeMenu === "function") state.openThemeMenu();
  const menu = document.getElementById("codex-dream-theme-menu");
  const cards = menu ? [...menu.querySelectorAll(".dream-theme-card")] : [];
  const active = cards.find((card) => card.getAttribute("aria-current") === "true") ?? null;
  const result = {
    codexShellVerified: true,
    themeSwitcherPresent: Boolean(capsule),
    themeSwitcherCompact: Boolean(capsule?.classList.contains("dream-theme-switcher-compact")),
    themeCardCount: cards.length,
    activeThemeId: active?.dataset?.themeId ?? null,
    themeSwitcherBindingReady: typeof window.__codexDreamSkinThemeSwitch === "function" &&
      typeof state?.setThemeCatalog === "function" && typeof state?.resolveThemeSwitch === "function",
  };
  if (!menuWasOpen && typeof state?.closeThemeMenu === "function") state.closeThemeMenu();
  return result;
})()`;

if (!Number.isInteger(port) || port < 1024 || port > 65535 ||
    !Number.isInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > 120000 ||
    !idPattern.test(browserId) || !targetIds.length || targetIds.some((id) => !idPattern.test(id))) {
  throw new Error("Theme switcher probe arguments are invalid");
}

const version = await readJson("/json/version");
validatedDebuggerUrl(version.webSocketDebuggerUrl, "browser", browserId);
const listedTargets = await readJson("/json/list");
const targetMap = new Map(listedTargets
  .filter((target) => target?.type === "page" && typeof target.url === "string" && target.url.startsWith("app://") &&
    typeof target.id === "string" && idPattern.test(target.id) && targetIds.includes(target.id))
  .map((target) => [target.id, target]));
const results = [];
for (const targetId of targetIds) {
  const target = targetMap.get(targetId);
  if (!target) throw new Error(`Verified target disappeared before theme switcher probing: ${targetId}`);
  let lastResult = null;
  let lastError = null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      lastResult = await evaluate(target, expression);
      lastError = null;
      if (lastResult?.codexShellVerified && lastResult.themeSwitcherPresent && lastResult.themeSwitcherBindingReady &&
          lastResult.themeCardCount > 0 && typeof lastResult.activeThemeId === "string") break;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!lastResult && lastError) throw lastError;
  results.push({ targetId, ...lastResult });
}
console.log(JSON.stringify(results));
'@
    $probeDataUrl = 'data:text/javascript;base64,' + [Convert]::ToBase64String(
      [System.Text.Encoding]::UTF8.GetBytes($themeSwitcherProbe))
    $probeArguments = @('--input-type=module', '-e', 'import(process.argv[1])', $probeDataUrl,
      "$Port", $cdpIdentity.BrowserId, '30000') + $targetIds
    $probeOutput = @(& $node.Path @probeArguments)
    if ($LASTEXITCODE -ne 0) { throw 'Theme switcher runtime probe failed.' }
    $switcherResults = @(($probeOutput -join "`n") | ConvertFrom-Json)
    foreach ($target in @($verification.targets)) {
      $switcher = @($switcherResults | Where-Object { $_.targetId -ceq $target.targetId })
      if ($switcher.Count -ne 1) { throw "Theme switcher probe result is missing for target $($target.targetId)." }
      foreach ($field in @(
        'themeSwitcherPresent', 'themeSwitcherCompact', 'themeCardCount', 'activeThemeId',
        'themeSwitcherBindingReady'
      )) {
        Add-Member -InputObject $target.result -NotePropertyName $field `
          -NotePropertyValue $switcher[0].$field -Force
      }
      $target.result.pass = [bool]($target.result.pass -and $switcher[0].codexShellVerified -and
        $target.result.themeSwitcherPresent -and
        $target.result.themeSwitcherBindingReady -and $target.result.themeCardCount -gt 0 -and
        -not [string]::IsNullOrWhiteSpace("$($target.result.activeThemeId)"))
    }
    $verification | ConvertTo-Json -Depth 12
    if (@($verification.targets | Where-Object { -not $_.result.pass }).Count -gt 0) {
      $verifyExitCode = 2
    }
  }
} finally {
  Exit-DreamSkinOperationLock -Mutex $operationLock
}
exit $verifyExitCode
