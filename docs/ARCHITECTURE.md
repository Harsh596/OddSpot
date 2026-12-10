# OddSpot — System Architecture

## 1. Serverless Deployment Topology

OddSpot is designed to run cleanly on **free-tier serverless hosting** (`Vercel Hobby` + `MongoDB Atlas M0`) while remaining runnable locally via Node 22 or Docker.

```mermaid
flowchart LR
  User["Campus Scout Browser (SPA / Leaflet)"] -->|HTTPS Static Bundle| VercelFE["Vercel Frontend (Vite Build)"]
  User -->|REST JSON /api/v1/*| VercelBE["Vercel Backend (@vercel/node -> backend/api/index.js)"]
  VercelBE -->|"Coalesced Connection Pool (maxPoolSize: 5)"| Atlas[("MongoDB Atlas M0 - oddspot")]
  VercelBE -.->|"Optional Free-Tier Add-Ons"| Optional["Cloudflare R2 / Cloudinary + Resend SMTP + Upstash Redis"]
```

### Cold-Start & Connection Management
- **Serverless Entry ([`backend/api/index.js`](file:///home/antigravity/Harsh596/OddSpot/backend/api/index.js))**:
  - Loads `.env` once, validates `JWT_SECRET` and `FUZZ_SECRET` (`>= 32` chars in production) on first cold invocation, awaits `connect()`, and delegates to the Express `app(req, res)`.
  - [`backend/vercel.json`](file:///home/antigravity/Harsh596/OddSpot/backend/vercel.json) routes `/(.*)` directly to `api/index.js`.
- **Connection Coalescing ([`backend/db.js`](file:///home/antigravity/Harsh596/OddSpot/backend/db.js))**:
  - Concurrent requests hitting a cold container share a single `connectPromise`, preventing duplicate connection storms against Atlas M0's 500-connection ceiling.
  - Pool size defaults to `5` when `process.env.VERCEL` is set (`10` elsewhere), with `maxTimeMS(5000)` enforced globally via Mongoose pre-hooks so runaway queries cannot tie up serverless execution time.

---

## 2. Backend API Pipeline & Modules

### Request Processing Order (`backend/app.js`)
1. **Security & Limits**: `helmet()`, allowlisted `CORS` (`FRONTEND_URL`), `requestId`, body size caps, recursion depth (`<= 10`), and NUL-byte (`\0`) rejection.
2. **Authentication Middleware ([`backend/middleware/auth.js`](file:///home/antigravity/Harsh596/OddSpot/backend/middleware/auth.js))**:
   - `requireAuth` and `optionalAuth` verify HS256 JWTs, enforce `tokenVersion` and `passwordChangedAt` invalidation, and reject `banned: true` accounts.
   - In-memory `userCache` (30s TTL) is strictly bounded at `1,000` entries to cap serverless RAM usage.
3. **Rate Limiting ([`backend/middleware/rateLimiter.js`](file:///home/antigravity/Harsh596/OddSpot/backend/middleware/rateLimiter.js))**:
   - Persists sliding buckets in MongoDB `RateLimit` documents (with a `2,000`-entry in-memory fallback when disconnected).
   - Trust scaling (`0.5x–1.5x`) treats default/neutral `trust === 0` as `1.0x` so new campus signups are not throttled prematurely.
   - Endpoint limiters include `authLimiter`, `createPostLimiter`, `voteLimiter`, `commentLimiter`, `reportLimiter`, `uploadSignLimiter`, `reactLimiter`, `revealLimiter`, and `visitLimiter`.
4. **Idempotency (`backend/middleware/idempotency.js`)**: Deduplicates retried mutating `POST` requests using `Idempotency-Key` headers backed by MongoDB TTL keys.
5. **Validation & Error Envelope (`backend/validators/`)**: Strict Zod `.strip()` / `.strict()` schemas paired with dual-compatible JSON error envelopes (`error`, `code`, `message`, `details`).

### Core Domain Engines
- **Geospatial Privacy & Verification**:
  - `utils/fuzzLocation.js`: Deterministic HMAC-SHA256 polar offset (`150m–400m`), seeded by pre-generated `postId` so `feedLocation` is fixed once per spot.
  - Distance responses for `hideExact: true` spots are quantized to `500m` bands (`utils/postSerializer.js`).
  - `POST /posts/:id/reveal` enforces `300m` physical arrival (daily cap: 10 reveals) without exposing distance in `403` errors; `POST /posts/:id/visit` enforces `50m` proximity and `>500 km/h` impossible-travel checks across prior visits.
- **Oddometer & Anti-Sybil Engine ([`backend/services/meter.js`](file:///home/antigravity/Harsh596/OddSpot/backend/services/meter.js))**:
  - Weights: `reaction (+5)`, `visit (+4)`, `unique commenter (+3)`, `like (+1)`, `dislike (-0.5)`.
  - Dynamic country threshold: 80th percentile (`clamped 50..500`) over active 14-day posts in the country (cached 5 min in production, bypassed in `NODE_ENV=test`).
  - `tier` ratchets irreversibly from `'city'` to `'country'` once promoted.
  - Velocity Trap: `>= 10` unique actors within `60s` atomically freezes `meter.score` (`velocityFrozen: true`) and routes the spot to moderation (`underReview: true`). Moderators can inspect/unfreeze via `POST /api/v1/mod/posts/:id/velocity`.
- **Background Maintenance ([`backend/services/scheduler.js`](file:///home/antigravity/Harsh596/OddSpot/backend/services/scheduler.js))**:
  - Distributed lock (`JobLock` collection) wraps `cleanupExpiredRecordsJob`, `refreshHotScoresJob` (using `calculateHotScore` + `.lean()` + `bulkWrite`), and `reconcileCountersJob`.
  - Default in-process scheduler interval is `6h` (`21600000 ms`) when running standalone; on Vercel serverless, these functions run on demand or via scheduled cron triggers.

---

## 3. Frontend Architecture (`frontend/src/`)

- **Routing & Shell (`App.jsx`)**: React 19 SPA using `HashRouter` with lazy-loaded route bundles wrapped in `ErrorBoundary` and `Suspense`.
- **Single-Flight Cross-Tab Auth (`api.js`, `AuthContext.jsx`)**:
  - 401 responses queue concurrent in-tab requests behind a single refresh flow protected across tabs via `navigator.locks.request('oddspot-token-refresh', ...)`. If another tab already rotated the single-use refresh token, waiting requests adopt the new `localStorage` access token immediately instead of triggering reuse revocation.
- **Theming Engine (`ThemeContext.jsx`, `styles/tokens.css`)**:
  - 8 accessible theme presets (`sunburst` default), validated hex overrides, live WCAG contrast calculation, and server synchronization via `oddspot-sync-theme` event on `getMe` / `login`.
- **Interactive Modules Restored on `ham1`**:
  - `OddspotMap.jsx`: Leaflet map with Web Mercator grid clustering, HTML-escaped SVG pins/popups, 400m dashed privacy zones, and `onMapClick` coordinate picker.
  - `PostDetail.jsx`: Complete live spot dossier composing `SafeVisitBanner`, `ImageGallery`, `RichText`, `OddometerGauge`, `ReactionBar`, `VisitActionPanel`, `ThenAndNowGallery`, `OddspotMap`, `CommentThread`, `ReportModal`, `MarkdownEditor` (24h edits + edit history), and Author Updates.
  - `SettingsPage.jsx`: 3-tab hub (**Appearance**, **Feed Rules** via `FeedRuleBuilder`, **Account & Privacy** with GDPR JSON export, password change, logout-all, and account deletion).
  - `ProfilePage.jsx`: Live user profile, real GeoJSON map of verified visits/spots, community memberships, and direct link to persisted Feed Rules.
