# TODO

## p1 Public Seed Readiness

- [p1][T-PUB-0001] Review the first public seed diff before the initial commit; confirm only source, public docs, generic examples, and third-party source dependencies are staged.
- [p1][T-PUB-0002] Run a clean configure/build/test pass from this repository after the first seed, preferably with `cmake --preset windows-gcc-ninja`, `cmake --build --preset windows-gcc-ninja`, and `ctest --preset windows-gcc-ninja --output-on-failure`.
- [p1][T-PUB-0003] Confirm no private checklist packs, customer/vendor artifacts, release binaries, local databases, logs, or Whisper/VUI assets are present in the initial public commit.

## p2 Public Release Follow-Up

- [p2][T-PUB-0100] Add public conformance tests for the specification once the first external compatibility policy settles.
- [p2][T-PUB-0101] Add richer generic `.chk` downloadable examples after reviewing each pack for public-safe content.
- [p2][T-PUB-0102] Decide whether the optional VUI/Whisper client should live in this repository later or in a companion repository.

## p2 Authoring Studio Follow-Up

- [p2][T-PUB-0110] Add browser automation for the authoring studio's edit,
  lint, Regenerate IDs, canonical rewrite, signed-in import, runner-open, and
  report path. Assert that an in-flight formatting response never overwrites
  newer typing.
- [p2][T-PUB-0111] Decide whether to compile the canonical parser, exporter, and
  XXH3 Slug ID implementation to WebAssembly so exact formatting can remain
  fully local/offline. Until then, make the public non-persisting formatter
  boundary conspicuous and keep its request-content logging disabled.
- [p2][T-PUB-0112] Add local validation and import/export for saved instance
  JSONL so anonymous users can retain their own run data as browser files
  without creating server-side state.
- [p2][T-PUB-0113] After owner/share authorization is enforced, replace the
  experimental global signed-in checklist dropdown with an entity-scoped
  saved-checklist catalog and explicit public/shared views.
- [p2][T-PUB-0114] Iterate on the predicate-authoring canvas after prototype
  feedback. The first follow-up added a collapsible horizontal inspector, the
  canonical four-slot predicate builder, subdued/unselected and emphasized/
  selected relationships, selected endpoint emphasis, shared-theme styling,
  and browser-tested drag-to-Markdown behavior. The next pass placed relationship
  routes above lane backgrounds, lifted a selected route above procedure cards,
  and added an explicit colored Expand/Collapse cue to the inspector. Remaining
  work: add a keyboard
  connection path, edit/replace for existing predicate tokens, large-checklist
  pan/zoom or focused subgraphs, and unresolved/external target handling.
- [p2][T-PUB-0115] Consolidate the canonical predicate token option/schema code
  shared by the runner relationship editor and Authoring Studio. The prototype
  intentionally reuses the same values through `authoring_model.js`, but the
  runner still has its older local copy.
- [p2][T-PUB-0116] Continue the shared-theme accessibility audit. The persisted
  controller and Settings selector now provide system, dark, light, and high-
  contrast choices across the primary pages. Remaining work: test every legacy
  runner state/control in all four modes and add explicit `forced-colors`
  handling where native browser behavior is insufficient.
- [p2][T-PUB-0117] Keep the compact shared navigation component and link order
  consistent across Home, Author, Run, Docs, Plans, Settings, and About as new
  public UI surfaces are added. One injected site shell now owns the product
  mark, mathematically centered navigation, and Session control on all six
  primary pages; do not reintroduce page-local copies.
- [p2][T-PUB-0118] Expand automated accessibility coverage beyond the current
  shell alignment, keyboard-dismissable Session panel, theme switching, and
  WCAG AA warning-text contrast checks. Add a full semantic/keyboard audit and
  representative screen-reader testing before calling the hosted UI generally
  accessible.

## p3 Security And Hosting

- [p3][T-PUB-0200] Production hosted/LAN security remains a follow-up. The
  documented public-data-only experimental boundary permits isolated Linux
  trials, but broader hosting still needs reviewed CSRF/CORS behavior, audit
  logging, rate limiting, backup/restore, and checklist-pack trust controls.
- [p3][T-PUB-0201] Add an explicit anonymous browser-only mode for reviewed
  public checklists: local/transient instances, local JSONL file/paste validation,
  and client-generated downloadable HTML/JSONL without server writes.
- [p3][T-PUB-0202] Make authentication state authoritative in the UI. Anonymous
  controls must say when work is local and transient; server persistence,
  server-side reports, imports, API access, and automation must require login.
  The shared Session panel now exposes the current token/scopes/entity/principal
  and completes the existing bootstrap OAuth flow inline; individual legacy
  controls still require a complete authorization-boundary review.
- [p3][T-PUB-0203] Add multi-user accounts and enforce owner or explicit-share
  authorization on every persisted instance, report, import, list, read, and
  mutation route before multi-user hosting is considered supported.
- [p3][T-PUB-0204] Add a provider-neutral external-identity link keyed by
  immutable issuer/subject identifiers. Treat Microsoft/Google email and display
  names as mutable display fields, never authorization keys.
- [p3][T-PUB-0207] Implement the open-signup Google and Microsoft OIDC prototype
  described in `docs/external_oidc_prototype.md`. Add maintained HTTPS/JWT/OIDC
  support, provider app registrations, discovery/JWKS validation, state, nonce,
  and PKCE. Derive the prototype entity principal from verified issuer/subject;
  do not accept a browser-supplied username as proof of identity.
- [p3][T-PUB-0208] Remove the bootstrap browser client's embedded OAuth secret
  and treat it as a public PKCE client before external signup is enabled.
- [p3][T-PUB-0205] Document and test hosted writable-path configuration,
  including a persistent `CHAX_REPORTS_ROOT` outside an immutable release tree.
- [p3][T-PUB-0206] Replace the authenticated last-report path locator with an
  opaque report ID, add report listing, and enforce owner/share authorization.
  The current hosted prototype now has a bearer-authenticated download button
  and canonical reports-root boundary validation; it does not yet provide the
  multi-user catalog or ownership model required for broader hosting.

## p4 Project Hygiene

- [p4][T-PUB-0300] Expand public contributor guidance as outside contributions arrive.
- [p4][T-PUB-0301] Add issue templates after the first real feedback cycle.
- [p4][T-PUB-0302] Validate and document specific ARM/embedded target profiles
  before naming individual devices as supported. Custom delivery may target
  small Linux or embedded-class hardware, but each toolchain, dependency set,
  resource envelope, and equipment interface requires its own verification.
