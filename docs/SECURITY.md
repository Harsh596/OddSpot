# OddSpot — Security Architecture & Operations Runbook

> Navigation: [README](../README.md) · [Idea & Workflow](IDEA_AND_WORKFLOW.md) · [Architecture](ARCHITECTURE.md) · [Database & Checklist](DATA_AND_OPTIMIZATION.md) · [Cookie Auth Plan](COOKIE_AUTH_PLAN.md) · [Roadmap](ROADMAP.md) · [OpenAPI](openapi.json)

---

## 1. Threat Model & Implemented Controls

| Threat Vector | Controls Implemented in Codebase | Verified Source |
| --- | --- | --- |
| **Exact Coordinate Leaks on `hideExact` Spots** | Deterministic HMAC-SHA256 polar offset (`150m–400m`) keyed by `FUZZ_SECRET` and pre-generated `_id`; API strips `feedLocation`, serves fuzzed `location`, quantizes `distanceMeters` to `500m` multiples; `POST /posts/:id/reveal` omits distance from `403` errors and skips visit notifications; `POST /posts` 20m duplicate check ignores other users' `hideExact: true` spots so probes cannot oracle hidden coordinates | [`backend/utils/fuzzLocation.js`](../backend/utils/fuzzLocation.js), [`postSerializer.js`](../backend/utils/postSerializer.js), [`routes/posts.js`](../backend/routes/posts.js) |
| **GPS Spoofing & Brute-Force Reveal** | `revealLimiter` (`15 / 15m` scaled by trust), daily cap of `10` reveals/user, `300m` radius on `/reveal`, `50m` radius + `visitLimiter` (`30 / 15m`) + `> 500 km/h` impossible-travel check against prior check-ins on `/visit` | [`backend/config/rateLimits.js`](../backend/config/rateLimits.js), [`utils/impossibleTravel.js`](../backend/utils/impossibleTravel.js), [`routes/posts.js`](../backend/routes/posts.js) |
| **XSS & Unsafe Image URLs** | All title, city, country, and image URL values interpolated into Leaflet markers/popups pass through `escapeHtml` and `safeImageUrl` (`https:` or localhost dev only); post markdown passes through `DOMPurify` in `RichText.jsx`; server rejects non-HTTPS, credentials, IP literals (`net.isIP`, hex/octal/integer), and `.local`/`.internal` targets with zero outbound DNS/HTTP fetches | [`frontend/src/components/map/OddspotMap.jsx`](../frontend/src/components/map/OddspotMap.jsx), [`backend/utils/imageUrlValidator.js`](../backend/utils/imageUrlValidator.js) |
| **Session Hijacking & Multi-Tab Refresh Races** | Short-lived HS256 access JWTs with optional `JWT_SECRETS` keyring rotation (`kid`); SHA-256 hashed single-use `RefreshToken` rotation with `familyId` reuse detection revoking the whole lineage on replay; `requireAuth` and `optionalAuth` enforce `tokenVersion`, `passwordChangedAt`, and `banned`; frontend coordinates concurrent 401 refreshes across browser tabs with `navigator.locks` (`oddspot-token-refresh`) before updating `localStorage` | [`backend/services/token.js`](../backend/services/token.js), [`backend/middleware/auth.js`](../backend/middleware/auth.js), [`frontend/src/api.js`](../frontend/src/api.js) |
| **Demo Credential Exposure in Prod** | One-click demo credential banner in `Login.jsx` is gated behind `import.meta.env.DEV`; test-post duplicate-bypass (`'test_chk post'`) is gated behind `NODE_ENV !== 'production'` | [`frontend/src/pages/Login.jsx`](../frontend/src/pages/Login.jsx), [`backend/routes/posts.js`](../backend/routes/posts.js) |
| **Payloads, DoS & ReDoS** | `helmet()`, strict allowlisted CORS (`FRONTEND_URL`), route-specific body caps (`2kb` login, `50kb` post parser / `20kb` post limit, `10kb` comment, `100kb` default), max JSON depth `10`, NUL-byte (`\0`) rejection, `Cache-Control: no-store` on auth/bearer traffic, ReDoS regex escaping on `/admin/users` search, capped in-memory Maps (`1,000–2,000` entries), and global `maxTimeMS(5000)` | [`backend/app.js`](../backend/app.js), [`middleware/bodyLimit.js`](../backend/middleware/bodyLimit.js), [`routes/admin.js`](../backend/routes/admin.js), [`backend/db.js`](../backend/db.js) |
| **Vote/Meter Brigading & Abuse** | `>= 10` unique actors within `60s` triggers atomic `velocityFrozen: true` + `underReview: true`, excluding the spot from public feeds (`GET /posts/nearby`, `/feed/*`, `/communities/:slug/posts`, `/users/:username/posts`) until staff review via `POST /api/v1/mod/posts/:id/velocity`; shadow-banned actors are silently ignored in comment counts, visits, `spotStatus`, and `meter` scores | [`backend/services/meter.js`](../backend/services/meter.js), [`routes/mod.js`](../backend/routes/mod.js), [`routes/comments.js`](../backend/routes/comments.js) |
| **Privilege Escalation & Audit Gaps** | Moderators cannot ban reporters who are moderators/admins (`403`); admins cannot self-demote (`403`); sensitive mod/admin actions append immutable `AuditLog` entries (`targetType` includes `'user'`) | [`backend/routes/mod.js`](../backend/routes/mod.js), [`routes/admin.js`](../backend/routes/admin.js), [`backend/services/audit.js`](../backend/services/audit.js) |

---

## 2. Privacy & GDPR Commitments

1. **Account Deletion & Content Anonymization (`DELETE /api/v1/auth/me`)**: Executes inside a MongoDB transaction (with sequential cleanup fallback if transactions are unavailable) to **anonymize** the user's `Post` and `Comment` documents via reassignment to `TOMBSTONE_USER_ID`, and **delete** the `User` account, `Vote` docs, `Reaction` docs, `Visit` docs, `Notification` docs (`userId` or `actorId`), `PostCommenter` rows, `RefreshToken` families, `EmailToken` records, and `Membership` records while decrementing affected `Community.memberCount` counters.
2. **Data Portability (`GET /api/v1/users/me/export`)**: Exports user profile, posts, comments, visits, reactions, community memberships, and notifications directly from `SettingsPage.jsx` or API.
3. **EXIF Photo Privacy Advisory**: When relying on `UPLOAD_PROVIDER=allowlist` (HTTPS URL mode), advise campus posters never to upload unstripped raw GPS-tagged originals from personal hosts; enable Cloudinary `fl_strip_profile` or a Cloudflare R2 Worker EXIF stripper before accepting direct mobile photo uploads.

---

## 3. Operations & Incident Runbook

### Incident 1 — Suspected Secret Exposure (`JWT_SECRET` or `FUZZ_SECRET`)
1. **Rotate `JWT_SECRET` Without Immediate Logouts (Zero-Downtime Keyring)**:
   - Set `JWT_SECRETS={"v1":"<old-secret>","v2":"<new-32+-char-secret>"}` and `JWT_CURRENT_KEY_ID=v2` in Vercel Backend env vars and redeploy.
   - Once old access tokens expire, remove `v1` from `JWT_SECRETS`.
2. **Force Global Re-Auth If Compromised**: Bump `tokenVersion` across affected `User` documents or revoke `RefreshToken` rows, and set a brand-new single `JWT_SECRET`.
3. **Coordinate Fuzzing Rotation (`FUZZ_SECRET`)**: Rotating `FUZZ_SECRET` changes newly saved fuzzed offsets; existing `feedLocation` fields remain stored unless recomputed (`backend/scripts/backfillFeedLocation.js`).

### Incident 2 — Vote / Reaction Brigading (`velocityFrozen: true`)
1. Check `GET /api/v1/mod/queue` or inspect flagged spots (`underReview: true`, `velocityFrozen: true`).
2. Verify activity legitimacy via recent `Vote`, `Reaction`, and `AuditLog` records.
3. Call `POST /api/v1/mod/posts/:id/velocity` with `{ "frozen": false, "clearUnderReview": true, "reason": "..." }` to unfreeze and restore feed visibility, **or** remove the spot / ban coordinated accounts via `POST /api/v1/mod/reports/:id/action`.
4. To recompute derived stats without unfreezing flagged spots, run:
   ```bash
   cd backend
   MONGODB_URI="<your-atlas-uri>" npm run db:reconcile
   ```
   *(Confirmed on `ham1`: `reconcileCounters.js` preserves `meter.score` for `velocityFrozen: true` spots.)*

### Incident 3 — Atlas M0 Approaching 400 MB Warning
1. Inspect exact per-collection & index byte usage:
   ```bash
   cd backend
   MONGODB_URI="<your-atlas-uri>" node scripts/storageReport.js
   ```
2. Verify MongoDB TTL monitors are active on `notifications`, `ratelimits`, `idempotencykeys`, `refreshtokens`, and `emailtokens`.
3. Take an off-cluster snapshot before cleanup:
   ```bash
   MONGODB_URI="<your-atlas-uri>" bash backend/scripts/backup.sh
   ```
4. If storage stays above `380 MB`, prune unused legacy indexes on `Post` (see [`DATA_AND_OPTIMIZATION.md`](DATA_AND_OPTIMIZATION.md)) or upgrade Atlas M0 -> M10.
