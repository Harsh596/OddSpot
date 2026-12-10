# OddSpot — Cookie Authentication Migration Plan

> Navigation: [README](../README.md) · [Security & Operations](SECURITY.md) · [Architecture](ARCHITECTURE.md) · [Roadmap](ROADMAP.md)

This document defines the phased migration path from Bearer JWTs stored in `localStorage` to **`httpOnly` cookie-based sessions** for OddSpot when deploying behind a custom same-site domain (`app.<campus-domain>` and `api.<campus-domain>` or unified Vercel rewrite routing).

---

## 1. Current State (`ham1` — Serverless Dual-Origin Compatible)

- Access tokens (`HS256` JWT) and single-use rotating refresh tokens (`RefreshToken` SHA-256 hashes with `familyId` reuse detection) are sent via JSON responses and `Authorization: Bearer <token>`.
- Cross-tab rotation races are mitigated client-side via `navigator.locks` in [`frontend/src/api.js`](../frontend/src/api.js).
- Because Vercel previews and separate `*.vercel.app` origins are cross-site relative to each other, Bearer auth avoids third-party cookie blocking during initial free-tier serverless launch.

---

## 2. Target Cookie Session Design

| Cookie / Control | Specification | Rationale |
| --- | --- | --- |
| **Access Session Cookie** | `__Host-oddspot_access=<jwt>; Path=/; Secure; HttpOnly; SameSite=Lax` | `__Host-` prefix forces `Secure`, root path (`Path=/`), and binds cookie strictly to exact host (no `Domain` attribute); `httpOnly` blocks XSS JavaScript exfiltration |
| **Refresh Session Cookie** | `__Host-oddspot_refresh=<opaque>; Path=/api/v1/auth; Secure; HttpOnly; SameSite=Strict` *(or `Path=/` + `__Host-`)* | Note: `__Host-` strictly requires `Path=/`, so bind `__Host-oddspot_refresh` at `Path=/` with `HttpOnly; Secure; SameSite=Strict` and only inspect it inside auth refresh/logout handlers |
| **CSRF Defense** | Double-submit / synchronizer `X-CSRF-Token` header on state-changing requests (`POST`, `PATCH`, `PUT`, `DELETE`) paired with strict `Origin` / `Referer` allowlist validation and `SameSite=Lax` / `SameSite=Strict` | Eliminates ambient cross-site request forgery even when cookies attach automatically |
| **Cache Headers** | Retain `Cache-Control: no-store, no-cache, must-revalidate` and `Pragma: no-cache` on auth routes and session-bearing responses | Prevents CDN or shared proxy caching of session cookies or user payloads |

---

## 3. Topology & Migration Prerequisites

1. **Same-Site Origin Requirement**: Move frontend and backend under the same registrable domain (e.g., Vercel Edge rewrites proxying `/api/*` to the backend deployment, or `app.oddspot.edu` + `api.oddspot.edu` over HTTPS).
2. **CORS Updates**: Keep exact-origin matching in `FRONTEND_URL` (`credentials: true`) and never use wildcard `*`.
3. **Middleware Refactor**:
   - [`backend/middleware/auth.js`](../backend/middleware/auth.js): Parse `__Host-oddspot_access` first (with temporary Bearer fallback during dual-mode rollout), preserving `tokenVersion`, `passwordChangedAt`, and `banned` checks.
   - Add CSRF verification middleware ahead of mutating routes whenever auth arrives via cookie instead of an explicit `Authorization` header.

---

## 4. Phased Cutover & Rollback Plan

1. **Stage 1 (Dual-Support Backend)**: Auth endpoints issue both JSON tokens and `httpOnly` `__Host-` cookies when a custom same-site domain is active; frontend adds `credentials: 'include'` while transitioning off `localStorage`.
2. **Stage 2 (Cookie-Primary Frontend)**: Strip refresh tokens from JSON bodies and `localStorage`, read CSRF token on boot/login, and attach `X-CSRF-Token` automatically in `apiRequest`.
3. **Stage 3 (Retire Bearer Storage)**: Disable JSON refresh token emission in production except for explicit CLI/mobile tokens if introduced later.
4. **Instant Rollback**: Feature-flag `COOKIE_AUTH_ENABLED=false` reverts clients to rotated Bearer tokens without altering `RefreshToken` or `User.tokenVersion` storage schemas.
