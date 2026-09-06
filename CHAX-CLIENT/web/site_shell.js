(function () {
  "use strict";

  const TOKEN_KEY = "chax_oauth_token";
  const PKCE_KEY = "chax_pkce";
  const DEFAULT_CLIENT_ID = "chax-ui-client";
  const DEFAULT_CLIENT_SECRET = "chax-ui-secret";
  const DEFAULT_SCOPE = "checklist:read checklist:write";
  const EXTERNAL_IDENTITY_HOST = "chax.cvmewt.com";
  const links = [
    ["home", "Home", "index.html"],
    ["author", "Author", "authoring.html"],
    ["run", "Run", "checklist_assistant.html"],
    ["docs", "Docs", "portal_help.html"],
    ["plans", "Plans", "authoring.html#plans"],
    ["settings", "Settings", "portal_settings.html"],
    ["about", "About", "about.html"],
  ];

  let authState = loadJson(TOKEN_KEY);
  let shell;
  let toggle;
  let panel;
  let statusLine;

  function loadJson(key) {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveAuth(nextState) {
    authState = nextState;
    if (nextState) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(nextState));
    else sessionStorage.removeItem(TOKEN_KEY);
    renderSession();
    window.dispatchEvent(new CustomEvent("chax:session-changed", {
      detail: { authState },
    }));
  }

  function tokenIsValid(state = authState) {
    if (state?.transport === "cookie") return true;
    if (!state?.access_token) return false;
    if (!state.expires_in) return true;
    return Date.now() + 5000 < (state.obtained_at || 0) + Number(state.expires_in) * 1000;
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;",
    }[character]));
  }

  function base64Url(bytes) {
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  function authParameters(pkce, action, credentials) {
    return {
      response_type: "code",
      client_id: pkce.clientId,
      redirect_uri: pkce.redirectUri,
      scope: pkce.scope,
      state: pkce.state,
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
      action,
      ...(credentials || {}),
    };
  }

  function setStatus(message, kind = "") {
    if (!statusLine) return;
    statusLine.textContent = message || "";
    statusLine.dataset.kind = kind;
  }

  function openPanel() {
    if (!panel || !toggle) return;
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    const focusTarget = panel.querySelector(tokenIsValid() ? "button" : "a, input");
    window.setTimeout(() => focusTarget?.focus(), 0);
  }

  function closePanel() {
    if (!panel || !toggle) return;
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  }

  function renderSession() {
    if (!panel || !toggle) return;
    const signedIn = tokenIsValid();
    toggle.classList.toggle("is-authenticated", signedIn);
    const summary = toggle.querySelector(".chax-session-summary");
    if (summary) {
      summary.textContent = signedIn
        ? (authState.entity_id ? `Entity ${authState.entity_id.slice(0, 8)}…` : "Signed in")
        : "Sign in";
    }

    if (!signedIn) {
      const hostedIdentity = window.location.hostname.toLowerCase() === EXTERNAL_IDENTITY_HOST;
      const providerActions = hostedIdentity ? `
        <div class="chax-session-provider-actions" aria-label="Identity provider sign-in">
          <a class="chax-session-primary" href="/auth/oidc/google/start">Continue with Google</a>
          <a class="chax-session-secondary" href="/auth/oidc/microsoft/start">Continue with Microsoft</a>
        </div>
        <p class="chax-session-scope-note">These providers authenticate only. Checklist Assistant requests the OpenID identifier scope, not access to your files or contacts.</p>
        <div class="chax-session-divider"><span>prototype administrator</span></div>` : "";
      panel.innerHTML = `
        <div class="chax-session-heading">
          <div><strong>Session</strong><small>${hostedIdentity ? "Use an identity provider or the prototype account." : "Use the prototype account."}</small></div>
          <button class="chax-session-close" type="button" aria-label="Close session panel">×</button>
        </div>
        ${providerActions}
        <form class="chax-session-form" id="chaxSessionForm">
          <label for="chaxSessionUsername">Username</label>
          <input id="chaxSessionUsername" name="username" autocomplete="username" required>
          <label for="chaxSessionPassword">Password</label>
          <input id="chaxSessionPassword" name="password" type="password" autocomplete="current-password" required>
          <button class="chax-session-primary" type="submit">Sign in</button>
        </form>
        <p class="chax-session-scope-note">This first-party prototype session requests checklist read and write access.</p>
        <p class="chax-session-status" id="chaxSessionStatus" role="status" aria-live="polite"></p>
        <div class="chax-session-footer">
          <span><a href="https://cvmewt.com/privacy/">Privacy</a> · <a href="https://cvmewt.com/terms/">Terms</a></span>
          <a href="portal_settings.html#appearance">Settings</a>
        </div>`;
      statusLine = panel.querySelector("#chaxSessionStatus");
      panel.querySelector(".chax-session-close")?.addEventListener("click", closePanel);
      panel.querySelector("form")?.addEventListener("submit", signInInline);
      return;
    }

    panel.innerHTML = `
      <div class="chax-session-heading">
        <div><strong>Session</strong><small>Current browser</small></div>
        <button class="chax-session-close" type="button" aria-label="Close session panel">×</button>
      </div>
      <dl class="chax-session-details">
        <div><dt>Session</dt><dd>${authState.transport === "cookie" ? "secure cookie" : "tab token"}</dd></div>
        <div><dt>Provider</dt><dd>${escapeHtml(authState.provider || "Checklist Assistant")}</dd></div>
        <div><dt>Scopes</dt><dd>${escapeHtml(authState.scope || "")}</dd></div>
        <div><dt>Entity ID</dt><dd>${escapeHtml(authState.entity_id || "loading…")}</dd></div>
        <div><dt>Principal</dt><dd>${escapeHtml(authState.entity_principal || "loading…")}</dd></div>
      </dl>
      <div class="chax-session-actions">
        <button class="chax-session-secondary" id="chaxSessionLogout" type="button">Sign out</button>
        <a href="portal_settings.html#appearance">Theme & settings</a>
      </div>`;
    statusLine = null;
    panel.querySelector(".chax-session-close")?.addEventListener("click", closePanel);
    panel.querySelector("#chaxSessionLogout")?.addEventListener("click", logout);
  }

  async function createPkce() {
    const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
    const verifier = base64Url(verifierBytes);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const config = window.CHAX_CONFIG || {};
    return {
      verifier,
      challenge: base64Url(new Uint8Array(digest)),
      state: base64Url(crypto.getRandomValues(new Uint8Array(18))),
      clientId: config.oauthClientId || DEFAULT_CLIENT_ID,
      clientSecret: config.oauthClientSecret || DEFAULT_CLIENT_SECRET,
      redirectUri: new URL("oauth_callback.html", window.location.href).toString(),
      baseUrl: window.location.origin,
      returnTo: `${window.location.pathname}${window.location.search}${window.location.hash}`,
      scope: DEFAULT_SCOPE,
    };
  }

  async function parseError(response, fallback) {
    const text = await response.text();
    try {
      const payload = text ? JSON.parse(text) : {};
      return payload.error?.message || payload.error_description || fallback;
    } catch {
      return fallback;
    }
  }

  async function signInInline(event) {
    event.preventDefault();
    if (!window.location.protocol.startsWith("http")) {
      setStatus("Sign-in requires the hosted or local HTTP application.", "error");
      return;
    }
    const form = event.currentTarget;
    const submit = form.querySelector("button[type=submit]");
    const username = String(new FormData(form).get("username") || "").trim();
    const password = String(new FormData(form).get("password") || "");
    if (!username || !password) return;
    submit.disabled = true;
    submit.textContent = "Signing in…";
    setStatus("Checking credentials…");

    try {
      const pkce = await createPkce();
      sessionStorage.setItem(PKCE_KEY, JSON.stringify(pkce));
      const loginResponse = await fetch(`${pkce.baseUrl}/oauth/authorize`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authParameters(pkce, "login", { username, password })),
      });
      const loginText = await loginResponse.text();
      if (!loginResponse.ok) throw new Error(await parseError(new Response(loginText), "Sign-in failed."));
      let callbackUrl = new URL(loginResponse.url);
      let code = callbackUrl.searchParams.get("code");
      let returnedState = callbackUrl.searchParams.get("state");
      if (!code) {
        if (!loginText.includes("<title>Authorize access</title>")) {
          throw new Error(loginText.includes("Invalid credentials") ? "Invalid username or password." : "Sign-in was not accepted.");
        }
        setStatus("Creating session…");
        const approveResponse = await fetch(`${pkce.baseUrl}/oauth/authorize`, {
          method: "POST",
          credentials: "same-origin",
          redirect: "follow",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(authParameters(pkce, "approve")),
        });
        if (!approveResponse.ok) {
          throw new Error(await parseError(approveResponse, "Session authorization failed."));
        }
        callbackUrl = new URL(approveResponse.url);
        code = callbackUrl.searchParams.get("code");
        returnedState = callbackUrl.searchParams.get("state");
      }
      if (!code || returnedState !== pkce.state) throw new Error("The authorization response was incomplete.");

      const tokenResponse = await fetch(`${pkce.baseUrl}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          client_id: pkce.clientId,
          client_secret: pkce.clientSecret,
          code,
          redirect_uri: pkce.redirectUri,
          code_verifier: pkce.verifier,
        }),
      });
      const tokenPayload = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !tokenPayload.access_token) {
        throw new Error(tokenPayload.error_description || tokenPayload.error?.message || "Token exchange failed.");
      }
      const nextState = {
        access_token: tokenPayload.access_token,
        refresh_token: tokenPayload.refresh_token,
        scope: tokenPayload.scope || pkce.scope,
        expires_in: tokenPayload.expires_in || 0,
        obtained_at: Date.now(),
      };
      sessionStorage.removeItem(PKCE_KEY);
      authState = nextState;
      await fetchIdentity();
      saveAuth(authState);
    } catch (error) {
      sessionStorage.removeItem(PKCE_KEY);
      setStatus(error.message || "Sign-in failed.", "error");
      submit.disabled = false;
      submit.textContent = "Sign in";
    }
  }

  async function fetchIdentity() {
    if (!tokenIsValid()) return;
    try {
      const headers = {};
      if (authState.access_token) headers.Authorization = `Bearer ${authState.access_token}`;
      const response = await fetch("/api/v1/me", {
        credentials: "same-origin",
        headers,
      });
      if (!response.ok) {
        if (response.status === 401 && authState.transport === "cookie") saveAuth(null);
        return;
      }
      const payload = await response.json();
      const entity = payload.data?.entity || payload.entity || {};
      const auth = payload.data?.auth || payload.auth || {};
      authState.entity_id = entity.entity_id || authState.entity_id || "";
      authState.entity_principal = entity.entity_principal || entity.principal || authState.entity_principal || "";
      if (Array.isArray(auth.scopes)) authState.scope = auth.scopes.join(" ");
      authState.provider = auth.provider || authState.provider || "";
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(authState));
    } catch {
      // The token remains useful even if identity enrichment is temporarily unavailable.
    }
  }

  function csrfToken() {
    const match = document.cookie.split(";").map((part) => part.trim())
      .find((part) => part.startsWith("__Host-chax_csrf="));
    return match ? decodeURIComponent(match.slice("__Host-chax_csrf=".length)) : "";
  }

  function authHeaders(extra = {}) {
    const headers = new Headers(extra);
    if (authState?.access_token) headers.set("Authorization", `Bearer ${authState.access_token}`);
    if (authState?.transport === "cookie") {
      const csrf = csrfToken();
      if (csrf) headers.set("X-Chax-CSRF", csrf);
    }
    return headers;
  }

  async function probeCookieSession() {
    if (authState?.access_token && tokenIsValid()) return;
    try {
      const response = await fetch("/api/v1/me", { credentials: "same-origin" });
      if (!response.ok) {
        if (authState?.transport === "cookie") saveAuth(null);
        return;
      }
      const payload = await response.json();
      const entity = payload.data?.entity || payload.entity || {};
      const auth = payload.data?.auth || payload.auth || {};
      if (auth.kind !== "user" || auth.provider !== "external-identity-bridge") return;
      saveAuth({
        transport: "cookie",
        provider: new URLSearchParams(window.location.search).get("provider") || auth.provider,
        scope: Array.isArray(auth.scopes) ? auth.scopes.join(" ") : "",
        entity_id: entity.entity_id || "",
        entity_principal: entity.entity_principal || entity.principal || "",
      });
      const location = new URL(window.location.href);
      if (location.searchParams.has("oidc")) {
        location.searchParams.delete("oidc");
        location.searchParams.delete("provider");
        history.replaceState(null, "", `${location.pathname}${location.search}${location.hash}`);
      }
    } catch {
      // The sign-in controls remain available when the hosted session probe is unavailable.
    }
  }

  async function logout() {
    sessionStorage.removeItem(PKCE_KEY);
    if (authState?.transport === "cookie") {
      try {
        await fetch("/auth/oidc/logout", {
          method: "POST",
          credentials: "same-origin",
          headers: authHeaders(),
        });
      } catch {
        // Clear local session metadata even if the short-lived server token expires naturally.
      }
    }
    saveAuth(null);
  }

  function initialize() {
    shell = document.querySelector("[data-chax-shell]");
    if (!shell) return;
    const active = shell.dataset.active || "";
    const context = shell.dataset.context || "Procedures for humans and machines";
    shell.classList.add("chax-site-header");
    shell.innerHTML = `
      <a class="chax-product-mark" href="index.html" aria-label="Checklist Assistant home">
        <span class="chax-product-glyph" aria-hidden="true">CA</span>
        <span class="chax-product-copy">
          <strong>Checklist Assistant<sup class="chax-tm" aria-label="trademark">™</sup></strong>
          <small>${escapeHtml(context)}</small>
        </span>
      </a>
      <nav class="chax-nav" aria-label="Checklist Assistant navigation">
        ${links.map(([key, label, href]) => {
          const selected = key === active;
          const panelTarget = key === "plans" && window.location.pathname.endsWith("/authoring.html")
            ? " data-panel-target=\"plans\""
            : "";
          return `<a${selected ? " class=\"active\" aria-current=\"page\"" : ""} href="${href}"${panelTarget}>${label}</a>`;
        }).join("")}
      </nav>
      <div class="chax-session-slot">
        <button class="chax-session-toggle" type="button" aria-expanded="false" aria-controls="chaxSessionPanel">
          <span class="chax-session-dot" aria-hidden="true"></span>
          <span><strong>Session</strong><small class="chax-session-summary">Sign in</small></span>
          <span class="chax-session-caret" aria-hidden="true">⌄</span>
        </button>
        <div class="chax-session-panel" id="chaxSessionPanel" hidden></div>
      </div>`;
    toggle = shell.querySelector(".chax-session-toggle");
    panel = shell.querySelector(".chax-session-panel");
    toggle?.addEventListener("click", () => panel.hidden ? openPanel() : closePanel());
    document.addEventListener("pointerdown", (event) => {
      if (!panel?.hidden && !shell.querySelector(".chax-session-slot")?.contains(event.target)) closePanel();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && panel && !panel.hidden) {
        closePanel();
        toggle?.focus();
      }
    });
    renderSession();
    if (tokenIsValid()) fetchIdentity().then(() => {
      renderSession();
      window.dispatchEvent(new CustomEvent("chax:session-changed", { detail: { authState } }));
    });
    else probeCookieSession();
  }

  window.ChaxSession = Object.freeze({
    open: openPanel,
    close: closePanel,
    logout,
    getState: () => authState,
    getHeaders: authHeaders,
    isValid: tokenIsValid,
    refresh: async () => {
      authState = loadJson(TOKEN_KEY);
      await fetchIdentity();
      renderSession();
      return authState;
    },
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize);
  else initialize();
})();
