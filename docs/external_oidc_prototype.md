# External OIDC prototype boundary

Status: planned; Google and Microsoft sign-in are not implemented yet.

The first hosted identity prototype may accept any account authenticated by a
configured Google or Microsoft OpenID Connect application. This is useful for a
public-data demonstration, but it is not an ownership or tenant-isolation model.
Until owner/share authorization exists, the UI must describe server data as a
public shared experiment and must not imply that signing in makes a checklist
private.

## Prototype identity

The provider proves an immutable OpenID Connect identity. CHAX derives its
existing entity identity from that verified value:

```text
entity_principal = oidc|<normalized issuer>|<subject>
entity_id        = ComputeEntityId(entity_principal)
```

`sub` and `iss` come only from a signature-validated ID token. Email,
`preferred_username`, and display name are optional mutable display fields; they
are never authorization keys. Keeping `CHAX_ENTITY_SALT` stable makes the same
verified principal produce the same prototype entity ID across service builds.
Google and Microsoft logins initially produce separate principals even when the
visible email belongs to the same person.

Later registration adds an internal account and explicit identity links:

```text
internal account
  <- Google issuer + subject
  <- Microsoft issuer + subject
  <- optional future local credential
```

That explicit linking/alias workflow is how multiple provider identities become
one user. It must require fresh authentication and must not merge accounts only
because their email strings match.

## Required authorization-code flow

1. Register HTTPS callback URLs for Google and Microsoft under the deployed
   CHAX hostname.
2. Begin login on the server, generate provider-specific state, nonce, and PKCE
   verifier/challenge values, and store them in a short-lived server session.
3. Redirect to the provider's authorization endpoint requesting only `openid`,
   `profile`, and `email` when email is useful for display.
4. On callback, require exact state and redirect matching, exchange the code over
   HTTPS, and validate the ID-token signature through the provider's discovery
   document and JWKS.
5. Validate issuer, audience, nonce, lifetime, and the configured Microsoft
   account/tenant policy before deriving the CHAX principal.
6. Issue CHAX's own short-lived authorization code/token using the verified
   principal. Provider access tokens do not become CHAX API tokens.

Use a maintained OIDC/JWT implementation. Do not implement JWT signature
verification by parsing a token payload in browser JavaScript.

## Configuration boundary

Provider registrations and secrets are deployment configuration, never public
repository data. Expected environment-level configuration includes enabled
providers, client IDs, client secrets where required, callback URLs, and the
accepted Microsoft account/tenant policy. The landing page should display a
provider button only when the server reports that provider as configured.

The current server cannot safely perform this flow yet:

- `src/platform/http_client.cpp` accepts only `http://`, so it cannot call OIDC
  discovery, token, or JWKS endpoints.
- The build has no maintained JWT/OIDC verification dependency.
- The hosted deployment does not yet have Google or Microsoft application
  registrations and callback credentials.
- The browser client still contains a bootstrap OAuth client secret even though
  a browser is a public client; it must move to PKCE without a secret.
- Persisted checklists, instances, and reports do not yet enforce owner/share
  authorization.

These are deliberate implementation gates, not reasons to ask users for another
password. Once the gates are complete, a verified provider identity is enough
to assign the deterministic prototype entity ID; the later account-linking layer
adds durable aliases, ownership, recovery, and collaboration.
