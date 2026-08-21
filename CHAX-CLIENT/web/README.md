# CHAX Web UI (Checklist Assistant)

## Primary Surfaces

The shared site shell keeps the same product mark, mathematically centered
navigation, and Session control on the primary public pages. Navigation order is
Home, Author, Run, Docs, Plans, Settings, and About. `site_shell.js` owns the
markup and session behavior; `theme.css` owns the presentation. Do not add a
page-local navigation or login widget.

`theme_controller.js` applies a browser-persisted system, dark, light, or high-
contrast preference before the stylesheet renders. The selector lives under
Settings > Appearance, and every Session panel links back to it.

The Plans projection compares free browser/local use, planned managed hosting,
and available Custom / Enterprise / Edge delivery.

`about.html` describes the public project, CVMewt's maintainer/consulting role,
and the custom-deployment boundary without disclosing any private checklist pack
or client identity.

## Flow Visualization Engine

See [`../../docs/flow_visual_engine_handoff.md`](../../docs/flow_visual_engine_handoff.md) for the implementation contract for connected Flow tab projections, including swimlanes, full graph, predicate overview, hierarchy relationships, and drilldown behavior.

The Flow tab is instance-aware. Select the checklist instance whose resolved rows and relationships you intend to inspect; a template/root view and a populated runtime instance can legitimately have very different visible relationship density.

## OAuth PKCE Login (Web)

1) Configure env on the server: `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET`, `BASE_URL`, `ADMIN_USER`, `ADMIN_PASSWORD` (for local dev auth), and ensure the redirect `http://<host>:<port>/CHAX-CLIENT/web/oauth_callback.html` is allow‑listed.
2) Open any primary UI page and expand **Session** in the top-right corner.
3) Enter the configured bootstrap username and password. The shared panel runs the existing PKCE (S256) authorization-code flow and consent exchange with same-origin requests, so the visible page does not navigate away. `oauth_callback.html` remains available for the older full-page flow and recovery.
4) The Session panel shows token status, scopes, entity ID, and principal. All API calls use the bearer token automatically, and the Runner/Author surfaces refresh their account-bound data after a session change.
5) Use **Sign out** to clear the tab's session token. The current bootstrap prototype also embeds its OAuth client secret in browser JavaScript; because a browser cannot keep a secret, this must be removed and the client treated as public before external signup is enabled (see the repository `TODO.md`). Microsoft/Google OIDC and general multi-user signup are not implemented by this panel.

Optional UI config (set in `checklist_assistant.html`):
- `window.CHAX_CONFIG.autoRefreshMs`: polling interval in milliseconds (set to `0` to disable).
- `window.CHAX_CONFIG.verifyAutoRefreshMs`: minimum interval for auto-refresh Verify graph checks (set to `0` to disable auto Verify refresh).
- `window.CHAX_CONFIG.autoRefreshPauseAfterInteractionMs`: pauses polling briefly after user scroll/interaction to keep large checklist browsing responsive.
- `window.CHAX_CONFIG.largeChecklistWarnThreshold`: row-count threshold where the instance indicator switches to a warning state (`⚠`) with a large-checklist advisory tooltip.
- `window.CHAX_CONFIG.deferVerifyRenderThreshold`: row-count threshold to defer Verify indicator refresh until after initial table render.
- `window.CHAX_CONFIG.instanceSeedConcurrency`: parallelism for seeding missing instance rows from template rows during instance creation/loading.
