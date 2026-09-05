(function () {
  "use strict";

  const CHECKLIST = "rm3100_magnetic_field_survey";
  const PACK = "examples";
  const TOKEN_KEY = "chax_oauth_token";
  const APP_VERSION = "rm3100-browser-collector-v1";
  const SETUP = Object.freeze({
    session: "Collector session",
    source: "Acquisition source",
    protocol: "Protocol validation",
    controller: "Collection controller",
  });
  const ANALYSIS_ROWS = Object.freeze({
    register: "Collection register",
    vector: "Latest mean field vector",
    magnitude: "Latest field magnitude",
    variation: "Latest field variation",
    peak: "Latest AC component",
    timeSeries: "Time-series evidence",
    spectrum: "Spectrum evidence",
    distribution: "Distribution evidence",
    package: "Machine data package",
  });
  const METHODS = Object.freeze([
    {
      id: "baseline",
      label: "Stationary baseline",
      prep: "Prep stationary baseline",
      capture: "Stationary baseline capture",
      tmrc: "0x96",
      cycleCount: 200,
      nominalRateHz: 37,
      zeroSeconds: 3,
      retainedSeconds: 15,
      phases: [{ start: 0, label: "RETAIN — KEEP EVERYTHING STATIONARY" }],
    },
    {
      id: "field-change",
      label: "Timed field change",
      prep: "Prep timed field change",
      capture: "Timed field change capture",
      tmrc: "0x92",
      cycleCount: 125,
      nominalRateHz: 243,
      zeroSeconds: 3,
      retainedSeconds: 20,
      phases: [
        { start: 0, label: "APPROACH — MOVE TO THE NEAR POSITION" },
        { start: 5, label: "HOLD — KEEP THE OBJECT AT THE NEAR POSITION" },
        { start: 15, label: "RETURN — MOVE BACK TO THE START POSITION" },
      ],
    },
    {
      id: "spectrum",
      label: "Spectral occupancy",
      prep: "Prep spectral occupancy",
      capture: "Spectral occupancy capture",
      tmrc: "0x92",
      cycleCount: 100,
      nominalRateHz: 302,
      zeroSeconds: 3,
      retainedSeconds: 30,
      phases: [{ start: 0, label: "RETAIN — KEEP THE DEFINED CONDITION UNCHANGED" }],
    },
  ]);

  const elements = Object.fromEntries([
    "instanceId", "loadInstance", "authLamp", "authStatus", "instanceLamp", "instanceStatus",
    "connectSerial", "disconnectSerial", "replayFile", "serialSupport", "sourceLamp",
    "sourceStatus", "protocolLamp", "protocolStatus", "armCollector", "disarmCollector",
    "armLamp", "armStatus", "cue", "cueDetail", "progressBar", "sampleCount", "elapsed",
    "xValue", "yValue", "zValue", "magnitudeValue", "evidenceStatus", "evidencePath",
    "selfTestStatus", "gallery", "clearGallery", "eventLog", "authBox", "signInForm",
    "username", "password", "signOut", "signInStatus",
  ].map((id) => [id, document.getElementById(id)]));

  const state = {
    token: null,
    instanceId: "",
    rows: new Map(),
    source: null,
    serial: null,
    connecting: false,
    replay: null,
    armed: false,
    running: false,
    polling: false,
    pollTimer: null,
    currentCapture: null,
    phaseUpdate: Promise.resolve(),
    galleryUrls: [],
  };

  const delay = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  const nowUtc = () => new Date().toISOString();
  const format = (value, digits = 3) => Number.isFinite(value) ? Number(value).toFixed(digits) : "—";

  function setLamp(element, value) {
    element.dataset.state = value || "";
  }

  function log(message) {
    const item = document.createElement("li");
    item.textContent = `${nowUtc()}  ${message}`;
    elements.eventLog.prepend(item);
  }

  function setCue(title, detail, progress = 0) {
    elements.cue.textContent = title;
    elements.cueDetail.textContent = detail;
    elements.progressBar.style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
  }

  function readToken() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || "null");
      if (parsed?.access_token) {
        state.token = parsed.access_token;
        setLamp(elements.authLamp, "pass");
        elements.authStatus.textContent = "Checklist Assistant session available";
        elements.authBox.open = false;
        elements.signOut.hidden = false;
        return true;
      }
    } catch {
      // Report the normal no-session state below.
    }
    state.token = null;
    setLamp(elements.authLamp, "fail");
    elements.authStatus.textContent = "Sign in below to authorize checklist read/write access";
    elements.authBox.open = true;
    elements.signOut.hidden = true;
    return false;
  }

  function base64Url(bytes) {
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  async function signIn(event) {
    event.preventDefault();
    const submit = elements.signInForm.querySelector('button[type="submit"]');
    const username = elements.username.value.trim();
    const password = elements.password.value;
    if (!username || !password) return;
    submit.disabled = true;
    elements.signInStatus.textContent = "Checking credentials…";
    try {
      const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
      const request = {
        response_type: "code",
        client_id: "chax-ui-client",
        redirect_uri: `${window.location.origin}/ui/oauth_callback.html`,
        scope: "checklist:read checklist:write",
        state: base64Url(crypto.getRandomValues(new Uint8Array(18))),
        code_challenge: base64Url(new Uint8Array(digest)),
        code_challenge_method: "S256",
      };
      const authorize = async (action, credentials = {}) => fetch("/oauth/authorize", {
        method: "POST",
        credentials: "same-origin",
        redirect: "follow",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...request, action, ...credentials }),
      });
      let response = await authorize("login", { username, password });
      let responseText = await response.text();
      if (!response.ok) throw new Error("Checklist Assistant rejected the sign-in request.");
      let callback = new URL(response.url);
      let code = callback.searchParams.get("code");
      let returnedState = callback.searchParams.get("state");
      if (!code) {
        if (!responseText.includes("<title>Authorize access</title>")) {
          throw new Error(responseText.includes("Invalid credentials") ? "Invalid username or password." : "Sign-in was not accepted.");
        }
        elements.signInStatus.textContent = "Creating browser session…";
        response = await authorize("approve");
        responseText = await response.text();
        if (!response.ok) throw new Error("Checklist Assistant did not authorize the browser session.");
        callback = new URL(response.url);
        code = callback.searchParams.get("code");
        returnedState = callback.searchParams.get("state");
      }
      if (!code || returnedState !== request.state) throw new Error("Authorization response was incomplete.");
      const tokenResponse = await fetch("/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          client_id: "chax-ui-client",
          client_secret: "chax-ui-secret",
          code,
          redirect_uri: request.redirect_uri,
          code_verifier: verifier,
        }),
      });
      const token = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !token.access_token) {
        throw new Error(token.error_description || "Checklist Assistant token exchange failed.");
      }
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify({
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        scope: token.scope || request.scope,
        expires_in: token.expires_in || 0,
        obtained_at: Date.now(),
      }));
      elements.password.value = "";
      elements.signInStatus.textContent = "Signed in. Open the checklist runner from this page so its new tab inherits the session.";
      readToken();
      refreshControls();
      log(`Checklist Assistant session established for ${username}.`);
    } catch (error) {
      elements.signInStatus.textContent = error.message;
      setLamp(elements.authLamp, "fail");
    } finally {
      submit.disabled = false;
    }
  }

  function signOut() {
    sessionStorage.removeItem(TOKEN_KEY);
    state.token = null;
    readToken();
    elements.signInStatus.textContent = "Signed out in this browser tab.";
    refreshControls();
  }

  async function api(path, options = {}) {
    if (!state.token && !readToken()) throw new Error("No Checklist Assistant session token is available.");
    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${state.token}`);
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const response = await fetch(path, { ...options, headers });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok === false) {
      if (response.status === 401) readToken();
      const error = new Error(payload.error?.message || `Checklist Assistant returned HTTP ${response.status}.`);
      error.status = response.status;
      error.details = payload.error?.details;
      throw error;
    }
    return payload.data ?? payload;
  }

  function query(values) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
    return params.toString();
  }

  function getRow(procedure) {
    return state.rows.get(procedure);
  }

  async function patchRow(procedure, update) {
    const row = getRow(procedure);
    if (!row) throw new Error(`Checklist instance is missing procedure “${procedure}”.`);
    const data = await api(`/api/v1/slugs/${encodeURIComponent(row.address_id)}`, {
      method: "PATCH",
      body: JSON.stringify(update),
    });
    state.rows.set(procedure, data);
    renderRows();
    return data;
  }

  async function loadRows(writeSession = false) {
    const data = await api(`/api/v1/slugs?${query({
      checklist: CHECKLIST,
      instance_id: state.instanceId,
      pack: PACK,
      checklist_dir: CHECKLIST,
    })}`);
    const rows = data.items || [];
    if (!rows.length) throw new Error(`No ${CHECKLIST} rows were found for instance ${state.instanceId}.`);
    state.rows = new Map(rows.map((row) => [row.procedure, row]));
    const required = [
      ...Object.values(SETUP),
      ...Object.values(ANALYSIS_ROWS),
      ...METHODS.flatMap((method) => [method.prep, method.capture]),
    ];
    const missing = required.filter((procedure) => !state.rows.has(procedure));
    if (missing.length) throw new Error(`This instance does not match the browser checklist revision. Missing: ${missing.join(", ")}.`);
    renderRows();
    if (writeSession) {
      await patchRow(SETUP.session, {
        result: `BOUND ${state.instanceId}`,
        status: "Pass",
        comment: `${APP_VERSION}; same-origin API ${window.location.origin}`,
      });
    }
    return rows;
  }

  async function loadInstance() {
    const instanceId = elements.instanceId.value.trim().toUpperCase();
    if (!/^[0-9A-Z]{16}$/.test(instanceId)) {
      throw new Error("Enter the 16-character Checklist Assistant instance ID.");
    }
    state.instanceId = instanceId;
    setLamp(elements.instanceLamp, "busy");
    elements.instanceStatus.textContent = `Loading ${instanceId}…`;
    await loadRows(true);
    setLamp(elements.instanceLamp, "pass");
    elements.instanceStatus.textContent = `Bound to ${instanceId}`;
    elements.evidencePath.textContent = `reports/${instanceId}/images/`;
    log(`Bound browser collector to checklist instance ${instanceId}.`);
    if (state.source) await writeSourceRows();
    refreshControls();
    setCue(state.source ? "READY TO ARM" : "CHOOSE A SOURCE", "No measurement begins until the collector is armed and a preparation relationship queues a capture.");
  }

  function rowState(row) {
    if (!row) return "not loaded";
    const status = row.status || "Blank";
    return row.result ? `${status}: ${row.result}` : status;
  }

  function renderRows() {
    for (const method of METHODS) {
      const card = document.querySelector(`[data-method="${method.id}"]`);
      card.querySelector('[data-role="prep"]').textContent = rowState(getRow(method.prep));
      card.querySelector('[data-role="capture"]').textContent = rowState(getRow(method.capture));
      card.dataset.active = String(state.currentCapture?.method.id === method.id);
    }
  }

  function refreshControls() {
    const ready = Boolean(state.instanceId && state.source && !state.running);
    elements.armCollector.disabled = !ready || state.armed;
    elements.disarmCollector.disabled = !state.armed;
    elements.connectSerial.disabled = Boolean(state.serial || state.connecting || state.running || !navigator.serial);
    elements.disconnectSerial.disabled = !state.serial || state.running;
  }

  function sourceDescription() {
    if (!state.source) return "";
    if (state.source.mode === "replay") return `REPLAY CSV ${state.source.fileName}`;
    const vid = state.source.usbVendorId == null ? "unknown" : `0x${state.source.usbVendorId.toString(16).padStart(4, "0")}`;
    const pid = state.source.usbProductId == null ? "unknown" : `0x${state.source.usbProductId.toString(16).padStart(4, "0")}`;
    return `LIVE WEB SERIAL VID=${vid} PID=${pid}`;
  }

  async function writeSourceRows() {
    if (!state.instanceId || !state.source) return;
    const description = sourceDescription();
    await patchRow(SETUP.source, {
      result: description,
      status: "Pass",
      comment: state.source.mode === "live"
        ? "Port selected through the browser permission prompt; no machine-specific COM or tty name is stored."
        : `Local file selected in browser at ${state.source.selectedAt}.`,
    });
    await patchRow(SETUP.protocol, {
      result: state.source.protocol,
      status: "Pass",
      comment: state.source.protocolComment,
    });
  }

  class SerialSession {
    constructor() {
      this.port = null;
      this.reader = null;
      this.readTask = null;
      this.parser = new RM3100Protocol.FrameParser();
      this.controlWaiters = [];
      this.closed = false;
      this.sampleFrames = 0;
    }

    async connect() {
      const grantedPorts = await navigator.serial.getPorts();
      this.port = grantedPorts.length === 1
        ? grantedPorts[0]
        : await navigator.serial.requestPort();
      await this.port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none", flowControl: "none" });
      this.closed = false;
      this.readTask = this.readLoop();
      log("Serial port opened at 115200 baud; allowing the board reset interval to finish.");
      await delay(1500);
      await this.command("STOP");
      await delay(150);
      const revisionReply = this.waitForControl(0xC3, 2200);
      await this.command("REVID");
      const revision = await revisionReply;
      if (revision.payload.length !== 1) throw new Error("RM3100 revision response had an unexpected payload length.");
      return { info: this.port.getInfo(), revision: revision.payload[0] };
    }

    async readLoop() {
      try {
        while (this.port?.readable && !this.closed) {
          this.reader = this.port.readable.getReader();
          try {
            while (!this.closed) {
              const { value, done } = await this.reader.read();
              if (done) break;
              if (!value) continue;
              const frames = this.parser.push(value);
              const arrived = performance.now();
              for (const frame of frames) {
                if (frame.kind === "control") this.receiveControl(frame);
                if (frame.kind === "samples") {
                  this.sampleFrames += 1;
                  receiveSamples(frame.samples, arrived);
                }
              }
            }
          } finally {
            this.reader.releaseLock();
            this.reader = null;
          }
          if (!this.port.readable) break;
        }
      } catch (error) {
        if (!this.closed) {
          log(`Serial reader stopped: ${error.message}`);
          setLamp(elements.protocolLamp, "fail");
          elements.protocolStatus.textContent = "Serial reader stopped unexpectedly";
        }
      }
    }

    receiveControl(frame) {
      const index = this.controlWaiters.findIndex((waiter) => waiter.type === frame.type);
      if (index >= 0) {
        const [waiter] = this.controlWaiters.splice(index, 1);
        window.clearTimeout(waiter.timeout);
        waiter.resolve(frame);
      }
      log(`Device control frame ${frame.name}: ${frame.payload.map((value) => `0x${value.toString(16).padStart(2, "0")}`).join(" ") || "empty"}.`);
    }

    waitForControl(type, timeoutMilliseconds) {
      return new Promise((resolve, reject) => {
        const waiter = { type, resolve, reject, timeout: null };
        waiter.timeout = window.setTimeout(() => {
          const index = this.controlWaiters.indexOf(waiter);
          if (index >= 0) this.controlWaiters.splice(index, 1);
          reject(new Error(`Timed out waiting for device control frame 0x${type.toString(16)}.`));
        }, timeoutMilliseconds);
        this.controlWaiters.push(waiter);
      });
    }

    async command(command) {
      if (!this.port?.writable) throw new Error("Serial port is not writable.");
      const writer = this.port.writable.getWriter();
      try {
        await writer.write(new TextEncoder().encode(`${command}\n`));
      } finally {
        writer.releaseLock();
      }
      log(`Sent device command: ${command}`);
    }

    async configure(method) {
      for (const command of ["STOP", `CC ${method.cycleCount}`, "STOP", `TMRC ${method.tmrc}`, "TMRC"]) {
        await this.command(command);
        await delay(130);
      }
      await this.command("STOP");
      await delay(250);
    }

    async disconnect() {
      this.closed = true;
      try { await this.command("STOP"); } catch { /* The port may already be gone. */ }
      try { await this.reader?.cancel(); } catch { /* Reader shutdown is best-effort. */ }
      try { await this.readTask; } catch { /* Error was reported by readLoop. */ }
      try { await this.port?.close(); } catch { /* Port may already be closed. */ }
      this.port = null;
    }
  }

  async function connectSerial() {
    if (!navigator.serial) throw new Error("This browser does not expose Web Serial. Use replay CSV here or open the page in a Web Serial-capable browser.");
    if (state.connecting || state.serial) return;
    state.connecting = true;
    refreshControls();
    setLamp(elements.sourceLamp, "busy");
    setLamp(elements.protocolLamp, "busy");
    elements.sourceStatus.textContent = "Waiting for browser port selection…";
    elements.protocolStatus.textContent = "Waiting for RM3100 revision response…";
    const session = new SerialSession();
    try {
      const verified = await session.connect();
      state.serial = session;
      state.replay = null;
      state.source = {
        mode: "live",
        selectedAt: nowUtc(),
        usbVendorId: verified.info.usbVendorId,
        usbProductId: verified.info.usbProductId,
        revision: verified.revision,
        protocol: `RM3100 BINARY STREAM REVID=0x${verified.revision.toString(16).padStart(2, "0")}`,
        protocolComment: `Validated sync 0xA5 0x5A and binary revision control frame; parser ${APP_VERSION}.`,
      };
      setLamp(elements.sourceLamp, "pass");
      setLamp(elements.protocolLamp, verified.revision === 0x22 ? "pass" : "busy");
      elements.sourceStatus.textContent = sourceDescription();
      elements.protocolStatus.textContent = state.source.protocol;
      log(`Live RM3100-compatible stream verified with REVID 0x${verified.revision.toString(16)}.`);
      await writeSourceRows();
      setCue("READY TO ARM", "The device is stopped. Arm the collector, prepare one method, then press Pass on that preparation row.");
    } catch (error) {
      await session.disconnect().catch(() => {});
      setLamp(elements.sourceLamp, "fail");
      setLamp(elements.protocolLamp, "fail");
      elements.sourceStatus.textContent = "Live connection failed";
      elements.protocolStatus.textContent = error.message;
      throw error;
    } finally {
      state.connecting = false;
      refreshControls();
    }
  }

  async function disconnectSerial() {
    await state.serial?.disconnect();
    state.serial = null;
    if (state.source?.mode === "live") state.source = null;
    setLamp(elements.sourceLamp, "");
    setLamp(elements.protocolLamp, "");
    elements.sourceStatus.textContent = "No acquisition source selected";
    elements.protocolStatus.textContent = "Protocol not verified";
    log("Serial source disconnected.");
    refreshControls();
  }

  async function chooseReplay(file) {
    const text = await file.text();
    const parsed = RM3100Protocol.parseCsv(text);
    state.replay = { file, parsed };
    if (state.serial) await disconnectSerial();
    state.source = {
      mode: "replay",
      fileName: file.name,
      selectedAt: nowUtc(),
      protocol: `CSV ${parsed.samples.length} SAMPLES`,
      protocolComment: `Validated elapsed_s, x_uT, y_uT, and z_uT with ${APP_VERSION}.`,
    };
    setLamp(elements.sourceLamp, "pass");
    setLamp(elements.protocolLamp, "pass");
    elements.sourceStatus.textContent = sourceDescription();
    elements.protocolStatus.textContent = state.source.protocol;
    log(`Replay CSV ${file.name} validated with ${parsed.samples.length} samples.`);
    await writeSourceRows();
    setCue("READY TO ARM", "Replay uses the same checklist gates, analysis, plots, and evidence upload, but does not claim live timing.");
    refreshControls();
  }

  async function arm() {
    if (!state.instanceId || !state.source) throw new Error("Load an instance and choose a valid source before arming.");
    state.armed = true;
    await patchRow(SETUP.controller, {
      result: `ARMED FOR 3 READINESS GATES (${state.source.mode.toUpperCase()})`,
      status: "Pass",
      comment: `Browser poll interval 400 ms; ${APP_VERSION}; armed ${nowUtc()}.`,
    });
    setLamp(elements.armLamp, "pass");
    elements.armStatus.textContent = "Armed and watching queued capture rows";
    setCue("WAITING FOR PREP PASS", "In Checklist Assistant, complete the physical setup for one method and mark its preparation row Pass.");
    log("Collector armed; waiting for a Pass relationship to set one capture row to Other.");
    refreshControls();
    schedulePoll(0);
  }

  async function disarm() {
    state.armed = false;
    if (state.instanceId) {
      await patchRow(SETUP.controller, {
        result: "DISARMED",
        status: "Other",
        comment: `Disarmed ${nowUtc()}; no queued method will start in this browser page.`,
      });
    }
    setLamp(elements.armLamp, "");
    elements.armStatus.textContent = "Not armed";
    setCue("DISARMED", "Existing data and report evidence are unchanged.");
    log("Collector disarmed.");
    refreshControls();
  }

  function schedulePoll(milliseconds = 400) {
    window.clearTimeout(state.pollTimer);
    state.pollTimer = window.setTimeout(poll, milliseconds);
  }

  async function poll() {
    if (!state.armed || state.polling) return;
    state.polling = true;
    try {
      await loadRows(false);
      if (!state.running) {
        const queued = METHODS.find((method) => {
          const prep = getRow(method.prep);
          const capture = getRow(method.capture);
          return prep?.status === "Pass" && capture?.status === "Other";
        });
        if (queued) runMethod(queued).catch(reportError);
      }
    } catch (error) {
      log(`Checklist polling error: ${error.message}`);
    } finally {
      state.polling = false;
      if (state.armed) schedulePoll();
    }
  }

  function receiveSamples(countSamples, arrivalPerformance) {
    const capture = state.currentCapture;
    const cycleCount = capture?.method.cycleCount || 200;
    const converted = countSamples.map((sample) => RM3100Protocol.convertCounts(sample, cycleCount));
    const latest = converted[converted.length - 1];
    elements.xValue.textContent = `${format(latest.x_uT)} µT`;
    elements.yValue.textContent = `${format(latest.y_uT)} µT`;
    elements.zValue.textContent = `${format(latest.z_uT)} µT`;
    elements.magnitudeValue.textContent = `${format(latest.mag_uT)} µT`;
    if (!capture) return;

    const nominalDelta = 1 / capture.method.nominalRateHz;
    if (capture.firstArrivalPerformance == null) {
      const batchSpan = Math.max(0, converted.length - 1) * nominalDelta;
      capture.firstArrivalPerformance = arrivalPerformance;
      capture.clockOriginPerformance = arrivalPerformance - batchSpan * 1000;
      capture.firstSampleUtc = new Date(Date.now() - batchSpan * 1000).toISOString();
      capture.firstBatchReceivedUtc = nowUtc();
      capture.resolveFirstSample();
    }
    const arrivalElapsed = (arrivalPerformance - capture.clockOriginPerformance) / 1000;
    const proposedStart = arrivalElapsed - Math.max(0, converted.length - 1) * nominalDelta;
    const start = capture.lastSampleElapsed == null
      ? Math.max(0, proposedStart)
      : Math.max(capture.lastSampleElapsed + nominalDelta, proposedStart);
    converted.forEach((sample, index) => {
      const elapsed = start + index * nominalDelta;
      if (elapsed <= capture.method.zeroSeconds + capture.method.retainedSeconds + 0.5) {
        capture.samples.push({ ...sample, elapsed_from_start_s: elapsed });
        capture.lastSampleElapsed = elapsed;
      }
    });
    elements.sampleCount.textContent = String(capture.samples.length);
    elements.elapsed.textContent = `${format(capture.lastSampleElapsed, 2)} s`;
  }

  function firstSamplePromise(capture, timeoutMilliseconds) {
    return Promise.race([
      new Promise((resolve) => { capture.resolveFirstSample = resolve; }),
      new Promise((_, reject) => window.setTimeout(
        () => reject(new Error("No valid RM3100 sample frame arrived after START.")),
        timeoutMilliseconds,
      )),
    ]);
  }

  function phaseFor(method, elapsedFromStart) {
    if (elapsedFromStart < method.zeroSeconds) {
      return {
        key: "zero",
        label: "ZERO — HOLD THE INITIAL CONDITION",
        detail: `${(method.zeroSeconds - elapsedFromStart).toFixed(1)} s until retained collection begins.`,
      };
    }
    const retained = elapsedFromStart - method.zeroSeconds;
    let phase = method.phases[0];
    for (const candidate of method.phases) if (retained >= candidate.start) phase = candidate;
    return {
      key: `retained-${phase.start}`,
      label: phase.label,
      detail: `${retained.toFixed(1)} / ${method.retainedSeconds.toFixed(1)} retained seconds.`,
    };
  }

  async function captureLive(method) {
    const readinessObservedUtc = nowUtc();
    await patchRow(method.capture, {
      result: `CONFIGURING TMRC ${method.tmrc}; CC ${method.cycleCount}`,
      status: "Other",
      comment: `Readiness observed ${readinessObservedUtc}; device will remain stopped until the command chain is complete.`,
    });
    setCue("CONFIGURING SENSOR", `STOP → CC ${method.cycleCount} → TMRC ${method.tmrc} → verify → STOP.`);
    await state.serial.configure(method);

    const capture = {
      method,
      samples: [],
      commandStartUtc: nowUtc(),
      firstArrivalPerformance: null,
      clockOriginPerformance: null,
      firstSampleUtc: null,
      firstBatchReceivedUtc: null,
      lastSampleElapsed: null,
      resolveFirstSample: () => {},
      phaseKey: "",
    };
    state.currentCapture = capture;
    renderRows();
    const firstSample = firstSamplePromise(capture, 5000);
    await state.serial.command("START");
    await firstSample;
    log(`${method.label} clock anchored to the first valid sample batch after START.`);

    const totalSeconds = method.zeroSeconds + method.retainedSeconds;
    while ((performance.now() - capture.clockOriginPerformance) / 1000 < totalSeconds) {
      const elapsed = (performance.now() - capture.clockOriginPerformance) / 1000;
      const phase = phaseFor(method, elapsed);
      setCue(phase.label, phase.detail, elapsed / totalSeconds);
      if (phase.key !== capture.phaseKey) {
        capture.phaseKey = phase.key;
        const phaseTime = nowUtc();
        state.phaseUpdate = state.phaseUpdate.then(() => patchRow(method.capture, {
          result: phase.label,
          status: "Other",
          comment: `${phase.detail} Cue emitted ${phaseTime}; clock basis is the first valid post-START sample batch.`,
        })).catch((error) => log(`Unable to write phase cue: ${error.message}`));
      }
      await delay(80);
    }
    state.currentCapture = null;
    await state.serial.command("STOP");
    await state.phaseUpdate;
    const completedUtc = nowUtc();

    const zeroSamples = capture.samples.filter((sample) => sample.elapsed_from_start_s < method.zeroSeconds);
    const retained = capture.samples.filter((sample) =>
      sample.elapsed_from_start_s >= method.zeroSeconds &&
      sample.elapsed_from_start_s <= totalSeconds);
    const expectedMinimum = Math.max(8, Math.floor(method.retainedSeconds * method.nominalRateHz * 0.2));
    if (zeroSamples.length < 4) throw new Error("The live capture did not contain enough zero-interval samples.");
    if (retained.length < expectedMinimum) {
      throw new Error(`The live capture retained ${retained.length} samples; at least ${expectedMinimum} were required.`);
    }
    const offsets = Object.fromEntries(["x", "y", "z"].map((axis) => [
      axis,
      zeroSamples.reduce((sum, sample) => sum + sample[`${axis}_uT`], 0) / zeroSamples.length,
    ]));
    const normalized = retained.map((sample) => {
      const x = sample.x_uT - offsets.x;
      const y = sample.y_uT - offsets.y;
      const z = sample.z_uT - offsets.z;
      return {
        ...sample,
        elapsed_s: sample.elapsed_from_start_s - method.zeroSeconds,
        x_uT_zero: x,
        y_uT_zero: y,
        z_uT_zero: z,
        mag_uT_zero: Math.hypot(x, y, z),
      };
    });
    return {
      samples: normalized,
      offsets,
      timing: {
        readiness_observed_utc: readinessObservedUtc,
        start_command_sent_utc: capture.commandStartUtc,
        first_sample_estimated_utc: capture.firstSampleUtc,
        first_batch_received_utc: capture.firstBatchReceivedUtc,
        completed_utc: completedUtc,
        clock_basis: "first valid post-START binary sample batch; samples within each batch interpolated at nominal profile rate",
        zero_seconds: method.zeroSeconds,
        retained_seconds: method.retainedSeconds,
      },
    };
  }

  function captureReplay(method) {
    const sourceSamples = state.replay.parsed.samples;
    const means = Object.fromEntries(["x", "y", "z"].map((axis) => [
      axis,
      sourceSamples.reduce((sum, sample) => sum + sample[`${axis}_uT`], 0) / sourceSamples.length,
    ]));
    const normalized = sourceSamples.map((sample) => {
      const x = Number.isFinite(sample.x_uT_zero) ? sample.x_uT_zero : sample.x_uT - means.x;
      const y = Number.isFinite(sample.y_uT_zero) ? sample.y_uT_zero : sample.y_uT - means.y;
      const z = Number.isFinite(sample.z_uT_zero) ? sample.z_uT_zero : sample.z_uT - means.z;
      return { ...sample, x_uT_zero: x, y_uT_zero: y, z_uT_zero: z,
        mag_uT_zero: Number.isFinite(sample.mag_uT_zero) ? sample.mag_uT_zero : Math.hypot(x, y, z) };
    });
    return {
      samples: normalized,
      offsets: means,
      timing: {
        replay_selected_utc: state.source.selectedAt,
        analysis_started_utc: nowUtc(),
        completed_utc: nowUtc(),
        clock_basis: "elapsed_s values in the operator-selected replay CSV; no live timing claim",
      },
    };
  }

  function timestampToken() {
    return nowUtc().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  }

  function canvasBlob(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("Browser could not encode a PNG plot.")),
      "image/png",
    ));
  }

  async function blobBase64(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  }

  async function uploadEvidence(path, content, type = "application/octet-stream") {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    return api("/api/v1/workspace/evidence", {
      method: "POST",
      body: JSON.stringify({
        checklist: CHECKLIST,
        instance_id: state.instanceId,
        pack: PACK,
        path,
        content_base64: await blobBase64(blob),
      }),
    });
  }

  async function readEvidenceDocument(path) {
    try {
      const data = await api(`/api/v1/workspace/evidence?${query({
        checklist: CHECKLIST,
        instance_id: state.instanceId,
        pack: PACK,
        path,
      })}`);
      return data.document;
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  function appendPreview(canvas, caption) {
    const blobUrl = canvas.toDataURL("image/png");
    state.galleryUrls.push(blobUrl);
    elements.gallery.querySelector(".empty")?.remove();
    const figure = document.createElement("figure");
    const image = document.createElement("img");
    image.src = blobUrl;
    image.alt = caption;
    const text = document.createElement("figcaption");
    text.textContent = caption;
    figure.append(image, text);
    elements.gallery.prepend(figure);
  }

  function compactAnalysis(analysis, occupancyData) {
    return {
      sample_count: analysis.sample_count,
      duration_s: analysis.duration_s,
      effective_sample_rate_hz: analysis.sample_rate_hz,
      mean_uT: analysis.mean_uT,
      mean_vector_magnitude_uT: analysis.mean_vector_magnitude_uT,
      rms_axis_uT: analysis.rms_axis_uT,
      rms_vector_deviation_uT: analysis.rms_vector_deviation_uT,
      magnitude_peak_to_peak_uT: analysis.magnitude_peak_to_peak_uT,
      dominant_axis: analysis.dominant_axis,
      strongest_component: analysis.strongest_component,
      fft_length: analysis.spectra.x.fftLength,
      occupancy: occupancyData ? {
        axis: occupancyData.axis,
        window_count: occupancyData.window_count,
        fft_length: occupancyData.fft_length,
      } : null,
    };
  }

  async function createEvidence(method, captureResult) {
    setCue("ANALYZING", "Calculating field summaries, FFTs, percentile occupancy, and report images.", 1);
    const analysis = RM3100Analysis.analyze(captureResult.samples);
    const occupancyData = RM3100Analysis.occupancy(captureResult.samples, analysis);
    const label = `${method.label} · ${analysis.sample_count} samples · ${analysis.sample_rate_hz.toFixed(2)} Hz effective`;
    const timeCanvas = RM3100Analysis.timeSeriesCanvas(captureResult.samples, label);
    const spectrumCanvas = RM3100Analysis.spectrumCanvas(analysis, label);
    const occupancyPlot = RM3100Analysis.occupancyCanvas(occupancyData, analysis, label);
    const plots = [
      { kind: "time-series", procedure: ANALYSIS_ROWS.timeSeries, canvas: timeCanvas },
      { kind: "spectrum", procedure: ANALYSIS_ROWS.spectrum, canvas: spectrumCanvas },
      ...(occupancyPlot ? [{ kind: "occupancy", procedure: ANALYSIS_ROWS.distribution, canvas: occupancyPlot }] : []),
    ];
    plots.forEach((plot) => appendPreview(plot.canvas, `${method.label}: ${plot.kind}`));

    const token = timestampToken();
    const collectionId = `${method.id}-${token}`;
    const root = `collections/${collectionId}`;
    const csvPath = `${root}/capture.csv`;
    const collectionSummaryPath = `${root}/summary.json`;
    const plotPaths = Object.fromEntries(plots.map((plot) => [plot.kind, `${root}/${plot.kind}.png`]));
    const summary = {
      schema: "rm3100-browser-collection-v1",
      collection_id: collectionId,
      checklist: CHECKLIST,
      instance_id: state.instanceId,
      method: {
        id: method.id,
        label: method.label,
        tmrc: method.tmrc,
        cycle_count: method.cycleCount,
        nominal_rate_hz: method.nominalRateHz,
        zero_seconds: method.zeroSeconds,
        retained_seconds: method.retainedSeconds,
        phases: method.phases,
      },
      acquisition: {
        mode: state.source.mode,
        source: sourceDescription(),
        replay_file_name: state.source.mode === "replay" ? state.source.fileName : null,
        protocol: state.source.protocol,
        timing: captureResult.timing,
        zero_offsets_uT: captureResult.offsets,
      },
      calculations: compactAnalysis(analysis, occupancyData),
      evidence: { csv: csvPath, collection_summary: collectionSummaryPath, plots: plotPaths },
      checklist_rows: {
        preparation: getRow(method.prep)?.address_id,
        capture: getRow(method.capture)?.address_id,
      },
      generated_by: APP_VERSION,
    };

    setCue("WRITING EVIDENCE", `Uploading ${plots.length} PNGs, normalized CSV, and machine-readable sidecars.`, 1);
    await uploadEvidence(csvPath, RM3100Analysis.toCsv(captureResult.samples), "text/csv;charset=utf-8");
    for (const plot of plots) await uploadEvidence(plotPaths[plot.kind], await canvasBlob(plot.canvas), "image/png");
    await uploadEvidence(collectionSummaryPath, `${JSON.stringify(summary, null, 2)}\n`, "application/json");

    const sessionSummary = await readEvidenceDocument("summary.json") || {
      schema: "rm3100-browser-session-v1",
      checklist: CHECKLIST,
      instance_id: state.instanceId,
      collections: [],
    };
    if (!Array.isArray(sessionSummary.collections)) sessionSummary.collections = [];
    sessionSummary.updated_utc = nowUtc();
    sessionSummary.generated_by = APP_VERSION;
    sessionSummary.collections.push({
      collection_id: collectionId,
      method: method.id,
      mode: state.source.mode,
      valid: true,
      captured_at: captureResult.timing.first_sample_estimated_utc || captureResult.timing.analysis_started_utc,
      source_csv: csvPath,
      summary: collectionSummaryPath,
      plots: plotPaths,
      sample_count: analysis.sample_count,
      effective_sample_rate_hz: analysis.sample_rate_hz,
    });

    const manifest = await readEvidenceDocument("manifest.json") || {
      schema: "chax-report-images-v1",
      images: [],
      attachments: [],
    };
    if (!Array.isArray(manifest.images)) manifest.images = [];
    if (!Array.isArray(manifest.attachments)) manifest.attachments = [];
    for (const plot of plots) {
      manifest.images.push({
        preview: plotPaths[plot.kind],
        caption: `${method.label}; ${plot.kind}; ${analysis.sample_count} samples at ${analysis.sample_rate_hz.toFixed(2)} Hz effective.`,
        procedure: plot.procedure,
        procedure_slug_id: getRow(plot.procedure)?.slug_id || "",
        captured_at: captureResult.timing.first_sample_estimated_utc || captureResult.timing.analysis_started_utc,
        source: csvPath,
      });
    }
    const attachmentPaths = [csvPath, collectionSummaryPath, "summary.json"];
    const existingAttachments = new Set(manifest.attachments.map((entry) => entry.path));
    for (const path of attachmentPaths) {
      if (!existingAttachments.has(path)) manifest.attachments.push({ path });
    }
    await uploadEvidence("summary.json", `${JSON.stringify(sessionSummary, null, 2)}\n`, "application/json");
    await uploadEvidence("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`, "application/json");

    return { analysis, occupancyData, summary, sessionSummary, manifest, collectionId, root, csvPath };
  }

  async function writeAnalysisRows(method, evidence) {
    const analysis = evidence.analysis;
    const sessionPath = `reports/${state.instanceId}/images/summary.json`;
    const manifestPath = `reports/${state.instanceId}/images/manifest.json`;
    await patchRow(ANALYSIS_ROWS.register, {
      result: `${evidence.sessionSummary.collections.length} COLLECTION(S); LATEST ${evidence.collectionId}`,
      status: "Pass",
      comment: `Session index: ${sessionPath}`,
    });
    await patchRow(ANALYSIS_ROWS.vector, {
      result: `X ${format(analysis.mean_uT.x)} µT; Y ${format(analysis.mean_uT.y)} µT; Z ${format(analysis.mean_uT.z)} µT`,
      status: "Pass",
      comment: `Collection: ${evidence.root}/summary.json`,
    });
    await patchRow(ANALYSIS_ROWS.magnitude, {
      result: `${format(analysis.mean_vector_magnitude_uT)} µT`,
      status: "Pass",
      comment: "Magnitude of the arithmetic mean vector; not an application limit.",
    });
    await patchRow(ANALYSIS_ROWS.variation, {
      result: `RMS Δ ${format(analysis.rms_vector_deviation_uT)} µT; |B| p-p ${format(analysis.magnitude_peak_to_peak_uT)} µT`,
      status: "Pass",
      comment: `Computed from ${analysis.sample_count} retained samples.`,
    });
    await patchRow(ANALYSIS_ROWS.peak, {
      result: `${analysis.strongest_component.axis.toUpperCase()} ${format(analysis.strongest_component.frequency_hz, 2)} Hz @ ${format(analysis.strongest_component.amplitude_uT)} µT`,
      status: "Pass",
      comment: `Hann FFT length ${analysis.spectra.x.fftLength}; effective rate ${format(analysis.sample_rate_hz, 2)} Hz.`,
    });
    await patchRow(ANALYSIS_ROWS.timeSeries, {
      result: evidence.summary.evidence.plots["time-series"], status: "Pass", comment: `Declared by ${manifestPath}`,
    });
    await patchRow(ANALYSIS_ROWS.spectrum, {
      result: evidence.summary.evidence.plots.spectrum, status: "Pass", comment: `Declared by ${manifestPath}`,
    });
    await patchRow(ANALYSIS_ROWS.distribution, evidence.summary.evidence.plots.occupancy ? {
      result: evidence.summary.evidence.plots.occupancy, status: "Pass", comment: `Declared by ${manifestPath}`,
    } : {
      result: "INSUFFICIENT WINDOWS", status: "NA", comment: "Capture was valid but too short for overlapping FFT occupancy bands.",
    });
    await patchRow(ANALYSIS_ROWS.package, {
      result: `${evidence.csvPath}; ${evidence.root}/summary.json`,
      status: "Pass",
      comment: `Report manifest: ${manifestPath}; session index: ${sessionPath}`,
    });
  }

  async function runMethod(method) {
    if (state.running) return;
    state.running = true;
    refreshControls();
    setLamp(elements.armLamp, "busy");
    log(`Queued checklist relationship observed for ${method.label}.`);
    try {
      const captureResult = state.source.mode === "live"
        ? await captureLive(method)
        : captureReplay(method);
      const evidence = await createEvidence(method, captureResult);
      await writeAnalysisRows(method, evidence);
      await patchRow(method.capture, {
        result: `COMPLETE ${evidence.analysis.sample_count} SAMPLES @ ${format(evidence.analysis.sample_rate_hz, 2)} HZ`,
        status: "Pass",
        comment: `Evidence: reports/${state.instanceId}/images/${evidence.root}/summary.json; completed ${nowUtc()}.`,
      });
      elements.evidenceStatus.textContent = `${method.label} written as ${evidence.collectionId}; Generate HTML Report is ready.`;
      setCue("COLLECTION COMPLETE", `${method.label}: evidence stored and checklist rows passed.`, 1);
      log(`${method.label} completed; report evidence manifest updated.`);
    } catch (error) {
      state.currentCapture = null;
      try { await state.serial?.command("STOP"); } catch { /* Stop is best-effort after failure. */ }
      try {
        await patchRow(method.capture, {
          result: "COLLECTION FAILED",
          status: "Fail",
          comment: `${error.message}; ${nowUtc()}`,
        });
      } catch (patchError) {
        log(`Unable to mark failed capture row: ${patchError.message}`);
      }
      setCue("COLLECTION FAILED", error.message, 0);
      log(`${method.label} failed: ${error.message}`);
    } finally {
      state.running = false;
      setLamp(elements.armLamp, state.armed ? "pass" : "");
      refreshControls();
      if (state.armed) schedulePoll(600);
    }
  }

  function clearGallery() {
    state.galleryUrls = [];
    elements.gallery.innerHTML = '<p class="empty">Completed collection plots appear here before they are included in the formal report.</p>';
  }

  function reportError(error) {
    log(`Error: ${error.message}`);
    setCue("ACTION NEEDED", error.message, 0);
  }

  function initialize() {
    readToken();
    const serialAvailable = Boolean(navigator.serial && window.isSecureContext);
    elements.serialSupport.textContent = serialAvailable
      ? "Live serial is available in this secure browser context. The browser will ask which USB device to open."
      : "Live serial is unavailable in this browser context. Replay CSV remains available; for live use, open the local HTTP page in a Web Serial-capable browser.";
    elements.connectSerial.disabled = !serialAvailable;
    if (!serialAvailable) setLamp(elements.protocolLamp, "busy");

    try {
      const protocol = RM3100Protocol.runSelfTest();
      const analysis = RM3100Analysis.runSelfTest();
      elements.selfTestStatus.textContent = `Pass: ${protocol.checks + analysis.checks} parser, CSV, FFT, and occupancy checks.`;
    } catch (error) {
      elements.selfTestStatus.textContent = `Fail: ${error.message}`;
      reportError(error);
    }

    const params = new URLSearchParams(window.location.search);
    const requestedInstance = (params.get("instance_id") || params.get("instance") || "").toUpperCase();
    if (/^[0-9A-Z]{16}$/.test(requestedInstance)) {
      elements.instanceId.value = requestedInstance;
      loadInstance().catch(reportError);
    }

    elements.loadInstance.addEventListener("click", () => loadInstance().catch(reportError));
    elements.instanceId.addEventListener("keydown", (event) => {
      if (event.key === "Enter") loadInstance().catch(reportError);
    });
    elements.connectSerial.addEventListener("click", () => connectSerial().catch(reportError));
    elements.disconnectSerial.addEventListener("click", () => disconnectSerial().catch(reportError));
    elements.replayFile.addEventListener("change", () => {
      const [file] = elements.replayFile.files;
      if (file) chooseReplay(file).catch(reportError);
    });
    elements.armCollector.addEventListener("click", () => arm().catch(reportError));
    elements.disarmCollector.addEventListener("click", () => disarm().catch(reportError));
    elements.clearGallery.addEventListener("click", clearGallery);
    elements.signInForm.addEventListener("submit", signIn);
    elements.signOut.addEventListener("click", signOut);
    window.addEventListener("chax:session-changed", readToken);
    navigator.serial?.addEventListener("disconnect", (event) => {
      if (state.serial?.port === event.target) disconnectSerial().catch(reportError);
    });
    refreshControls();
    log(`${APP_VERSION} loaded; no external JavaScript dependencies.`);
  }

  initialize();
})();
