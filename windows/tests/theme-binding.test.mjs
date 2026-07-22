import assert from "node:assert/strict";
import vm from "node:vm";
import {
  THEME_SWITCH_BINDING,
  attachThemeSwitchBinding,
  createThemeBindingLifecycle,
  dispatchCdpListeners,
  pushThemeCatalog,
  pushThemeSwitchResult,
} from "../scripts/injector.mjs";

class FakeCdpSession {
  constructor({ executionContextId = 17, evaluate = null } = {}) {
    this.defaultExecutionContextId = executionContextId;
    this.sent = [];
    this.evaluations = [];
    this.listeners = new Map();
    this.listenerRegistrations = [];
    this.evaluateAdapter = evaluate;
  }

  async send(method, params = {}) {
    this.sent.push({ method, params });
    return {};
  }

  on(method, listener) {
    this.listenerRegistrations.push(method);
    const listeners = this.listeners.get(method) ?? [];
    listeners.push(listener);
    this.listeners.set(method, listeners);
    return () => {
      const current = this.listeners.get(method) ?? [];
      this.listeners.set(method, current.filter((item) => item !== listener));
    };
  }

  async evaluate(expression) {
    this.evaluations.push(expression);
    if (this.evaluateAdapter) return this.evaluateAdapter(expression);
    return undefined;
  }

  emit(method, params) {
    return (this.listeners.get(method) ?? []).map((listener) => listener(params));
  }
}

function bindingEvent(payload, overrides = {}) {
  return {
    name: THEME_SWITCH_BINDING,
    executionContextId: 17,
    payload: JSON.stringify(payload),
    ...overrides,
  };
}

function validRequest(requestId = "req-1", themeId = "ice-sea-starlight") {
  return { action: "switchTheme", requestId, themeId };
}

assert.equal(THEME_SWITCH_BINDING, "__codexDreamSkinThemeSwitch");

{
  const session = { id: "primary" };
  let verified = true;
  let serviceCreations = 0;
  let serviceDisposals = 0;
  let bindingCreations = 0;
  let bindingDisposals = 0;
  let refreshes = 0;
  const lifecycle = createThemeBindingLifecycle({
    async verifySession(id, candidate) {
      assert.equal(id, "primary");
      assert.equal(candidate, session);
      return verified;
    },
    createService() {
      serviceCreations += 1;
      return { dispose() { serviceDisposals += 1; } };
    },
    async createBinding({ id, session: candidate, service }) {
      assert.equal(id, "primary");
      assert.equal(candidate, session);
      assert.ok(service);
      bindingCreations += 1;
      return {
        async refresh({ force }) {
          assert.equal(force, true);
          refreshes += 1;
        },
        async dispose() { bindingDisposals += 1; },
      };
    },
  });

  assert.equal(await lifecycle.reconcile("primary", session, { force: true }), true);
  assert.deepEqual({ serviceCreations, bindingCreations, refreshes }, {
    serviceCreations: 1,
    bindingCreations: 1,
    refreshes: 1,
  });

  verified = false;
  assert.equal(await lifecycle.reconcile("primary", session, { force: true }), false,
    "A still-listed target must lose binding authority when shell verification fails.");
  assert.deepEqual({ bindingDisposals, serviceDisposals }, {
    bindingDisposals: 1,
    serviceDisposals: 1,
  });

  verified = true;
  assert.equal(await lifecycle.reconcile("primary", session, { force: true }), true,
    "A still-listed target may reattach only after shell verification recovers.");
  assert.deepEqual({ serviceCreations, bindingCreations, refreshes }, {
    serviceCreations: 2,
    bindingCreations: 2,
    refreshes: 2,
  });

  await lifecycle.dispose();
  assert.deepEqual({ bindingDisposals, serviceDisposals }, {
    bindingDisposals: 2,
    serviceDisposals: 2,
  });
}

{
  const unhandled = [];
  const onUnhandled = (error) => { unhandled.push(error); };
  process.on("unhandledRejection", onUnhandled);
  const session = new FakeCdpSession();
  let rejectEvaluation = true;
  let switchCalls = 0;
  session.evaluateAdapter = async () => {
    if (rejectEvaluation) throw new Error("renderer navigated during callback");
    return undefined;
  };
  const binding = await attachThemeSwitchBinding({
    session,
    service: {
      async switchTheme(themeId) {
        switchCalls += 1;
        return { ok: true, themeId, name: themeId, catalog: { activeThemeId: themeId, themes: [] } };
      },
    },
    getAppearance: () => "dark",
    isActive: () => true,
  });

  try {
    const listeners = session.listeners.get("Runtime.bindingCalled");
    assert.doesNotThrow(() => dispatchCdpListeners(
      listeners,
      bindingEvent({}, { payload: "not-json" }),
    ));
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, [],
      "Rejected renderer evaluation must be contained at the CDP listener dispatch boundary.");

    rejectEvaluation = false;
    dispatchCdpListeners(listeners, bindingEvent(validRequest("req-after-rejection")));
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(switchCalls, 1,
      "A contained listener rejection must not stop later binding events.");
  } finally {
    await binding.dispose();
    process.removeListener("unhandledRejection", onUnhandled);
  }
}

{
  const delivered = { catalogs: [], results: [] };
  const context = {
    window: {
      __CODEX_DREAM_SKIN_STATE__: {
        setThemeCatalog(value) { delivered.catalogs.push(value); },
        resolveThemeSwitch(value) { delivered.results.push(value); },
      },
    },
    globalThis: { compromised: false },
  };
  const session = new FakeCdpSession({
    evaluate: (expression) => vm.runInNewContext(expression, context),
  });
  const hostileText = `\"); globalThis.compromised = true; //\u2028C:\\private\\theme`;
  const catalog = {
    activeThemeId: hostileText,
    themes: [{ id: "safe", name: hostileText, thumbnailDataUrl: null }],
  };
  const result = { ok: false, requestId: "req-safe", code: "switch-failed", message: hostileText };

  await pushThemeCatalog(session, catalog);
  await pushThemeSwitchResult(session, result);

  assert.equal(JSON.stringify(delivered.catalogs), JSON.stringify([catalog]));
  assert.equal(JSON.stringify(delivered.results), JSON.stringify([result]));
  assert.equal(context.globalThis.compromised, false,
    "Renderer callback values must not become executable source.");
  assert.equal(session.evaluations.length, 2);
  assert.match(session.evaluations[0], /setThemeCatalog\?\./);
  assert.match(session.evaluations[1], /resolveThemeSwitch\?\./);
}

{
  const session = new FakeCdpSession();
  let active = true;
  const switched = [];
  const service = {
    async switchTheme(themeId) {
      switched.push(themeId);
      return {
        ok: true,
        themeId,
        name: "Ice Sea Starlight",
        catalog: { activeThemeId: themeId, themes: [] },
      };
    },
  };
  const binding = await attachThemeSwitchBinding({
    session,
    service,
    getAppearance: () => "dark",
    isActive: async () => active,
  });

  assert.deepEqual(session.sent[0], {
    method: "Runtime.addBinding",
    params: { name: THEME_SWITCH_BINDING },
  });
  assert.equal(session.sent.filter((call) => call.method === "Runtime.addBinding").length, 1,
    "A verified session receives exactly one binding registration.");
  assert.deepEqual(session.listenerRegistrations, ["Runtime.bindingCalled"],
    "A verified session receives exactly one binding listener.");

  await Promise.all(session.emit("Runtime.bindingCalled",
    bindingEvent(validRequest(), { name: "__wrongBinding" })));
  await Promise.all(session.emit("Runtime.bindingCalled",
    bindingEvent(validRequest(), { executionContextId: 99 })));
  session.defaultExecutionContextId = 99;
  await Promise.all(session.emit("Runtime.bindingCalled", bindingEvent(validRequest())));
  session.defaultExecutionContextId = 17;
  active = false;
  await Promise.all(session.emit("Runtime.bindingCalled", bindingEvent(validRequest())));
  active = true;
  assert.deepEqual(switched, [],
    "Wrong bindings, stale contexts, and inactive sessions must not reach the service.");
  assert.equal(session.evaluations.length, 0);

  for (const invalidPayload of [
    "not-json",
    JSON.stringify({ action: "switchTheme", requestId: "req-1", themeId: "../escape" }),
    JSON.stringify({ action: "other", requestId: "req-1", themeId: "ice-sea-starlight" }),
    JSON.stringify({ action: "switchTheme", requestId: "req-1", themeId: "ice-sea-starlight", path: "C:\\private" }),
  ]) {
    await Promise.all(session.emit("Runtime.bindingCalled", bindingEvent({}, { payload: invalidPayload })));
  }
  assert.deepEqual(switched, [], "Malformed binding payloads must not reach the service.");
  assert.equal(session.evaluations.length, 4);
  for (const expression of session.evaluations) {
    assert.match(expression, /"code":"invalid-request"/);
    assert.doesNotMatch(expression, /private|escape|not-json/,
      "Invalid-request responses must not echo rejected payload data.");
  }

  await Promise.all(session.emit("Runtime.bindingCalled", bindingEvent(validRequest())));
  assert.deepEqual(switched, ["ice-sea-starlight"]);
  assert.equal(session.evaluations.length, 6,
    "A successful request publishes its refreshed catalog before its result.");
  assert.match(session.evaluations[4], /setThemeCatalog/);
  assert.match(session.evaluations[5], /resolveThemeSwitch/);
  assert.match(session.evaluations[5], /"ok":true/);
  assert.doesNotMatch(session.evaluations[5], /catalog/,
    "The switch result must not duplicate catalog thumbnail data.");

  await binding.dispose();
  assert.equal((session.listeners.get("Runtime.bindingCalled") ?? []).length, 0);
  assert.equal(session.sent.filter((call) => call.method === "Runtime.removeBinding").length, 1);
  await Promise.all(session.emit("Runtime.bindingCalled", bindingEvent(validRequest("req-after-dispose"))));
  assert.deepEqual(switched, ["ice-sea-starlight"]);
}

{
  const session = new FakeCdpSession();
  let releaseFirst;
  let switchCalls = 0;
  let concurrent = 0;
  let maxConcurrent = 0;
  const firstSwitch = new Promise((resolve) => { releaseFirst = resolve; });
  const service = {
    async switchTheme(themeId) {
      switchCalls += 1;
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await firstSwitch;
      concurrent -= 1;
      return { ok: true, themeId, name: themeId, catalog: { activeThemeId: themeId, themes: [] } };
    },
  };
  const binding = await attachThemeSwitchBinding({
    session,
    service,
    getAppearance: () => "light",
    isActive: () => true,
  });

  const first = session.emit("Runtime.bindingCalled", bindingEvent(validRequest("req-first")))[0];
  await new Promise((resolve) => setImmediate(resolve));
  const second = session.emit("Runtime.bindingCalled", bindingEvent(validRequest("req-second")))[0];
  await second;
  assert.equal(switchCalls, 1, "A concurrent request must not enter the switching service.");
  assert.equal(maxConcurrent, 1);
  assert.match(session.evaluations.at(-1), /"code":"busy"/);

  releaseFirst();
  await first;
  await binding.dispose();
}

{
  for (const [errorMessage, expectedCode] of [
    ["Theme switch is already in progress (busy)", "busy"],
    ["Theme ID is unavailable at C:\\private\\theme", "unavailable"],
    ["PowerShell failed at C:\\private\\theme", "switch-failed"],
  ]) {
    const session = new FakeCdpSession();
    const binding = await attachThemeSwitchBinding({
      session,
      service: { async switchTheme() { throw new Error(errorMessage); } },
      getAppearance: () => "dark",
      isActive: () => true,
    });
    await Promise.all(session.emit("Runtime.bindingCalled", bindingEvent(validRequest("req-error"))));
    assert.match(session.evaluations.at(-1), new RegExp(`"code":"${expectedCode}"`));
    assert.doesNotMatch(session.evaluations.at(-1), /PowerShell|private|theme\\\\theme|stack/,
      "Service failures must be reduced to fixed renderer-safe errors.");
    await binding.dispose();
  }
}

console.log("PASS: restricted CDP theme binding validates context and payloads, serializes switches, and safely delivers values.");
