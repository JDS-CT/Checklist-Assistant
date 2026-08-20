# Security

Checklist Assistant remains local-first by default. Binding the server to
`127.0.0.1` and using it on the same workstation is the simplest supported
configuration. Isolated, public-data-only hosted experiments are also allowed
when the deployment boundary below is enforced.

## Supported Initial Use

- Local development and local checklist execution.
- Local browser UI served by the C++ server.
- Local MCP or script clients that connect to the same machine.
- Experimental, single-organization hosting on a dedicated or disposable Linux
  host using only reviewed public checklist packs.

## Experimental Hosting Boundary

An internet-facing experiment should:

- Run the server as an unprivileged service account and bind it to loopback.
- Put a maintained TLS reverse proxy in front of the application.
- Keep bearer-protected API routes and the built-in OAuth login enabled; do not
  enable `CHAX_LOCALHOST_NOAUTH` or simple authorization for proxied requests.
- Keep writable runtime state separate from the source/release tree and limit
  the service's filesystem and process privileges.
- Deploy only reviewed public packs. A pack's enabled scripts are executable
  code and inherit the service account's allowed access.
- Treat the instance as disposable and retain a tested rebuild or restore path.
- Describe the site as experimental, not as a hardened multi-tenant service.

## Not Yet Recommended

- Exposing a personal workstation or home-LAN instance to the internet.
- Multi-tenant hosting for mutually untrusted users.
- Treating the bootstrap administrator OAuth flow as Google/Microsoft login or
  as multi-user account isolation. External OIDC is not implemented; see
  `docs/external_oidc_prototype.md` for its validation and identity boundary.
- Hosting private/customer data before authorization, audit, retention, and
  restore policies have been reviewed for that data.
- Storing secrets in checklist packs, scripts, prompts, or MCP configuration.

Production hosting hardening is tracked in `TODO.md`. Before broader deployment,
the project still needs sharper guidance for CSRF/CORS boundaries, audit
logging, backup/restore, rate limiting, and checklist-pack trust.

## Reporting Issues

For now, open a GitHub issue with a clear reproduction. Do not include private checklist packs, credentials, logs with secrets, or customer material.

Examples in issues, documentation, tests, and fixtures must be invented and product-neutral. Treat customer part numbers, product or machine identifiers, measured limits, report templates, and operational wording as customer material even when they contain no credential or personal information. Replace such material with a fresh generic example rather than attempting a minimal redaction.
