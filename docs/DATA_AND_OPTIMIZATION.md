# OddSpot — Database Schema, Optimization & Setup Checklist

> Navigation: [README](../README.md) · [Idea & Workflow](IDEA_AND_WORKFLOW.md) · [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md) · [Roadmap](ROADMAP.md) · [OpenAPI](openapi.json)

---

## 1. MongoDB Data Model (All 18 Collections)

All 18 Mongoose models are exported by [`backend/models/index.js`](../backend/models/index.js). Queries default to `strictQuery: true` and enforce a global `maxTimeMS(5000)` guard in [`backend/db.js`](../backend/db.js).

### Core Domain Collections

| Model | Collection | Key Fields | Indexes & Constraints | Retention / Notes |
| --- | --- | --- | --- | --- |
| `User` | `users` | `username`, `usernameLower`, `email`, `emailLower`, `passwordHash`, `role`, `tokenVersion`, `passwordChangedAt`, `shadowBanned`, `banned`, `trust`, `lastPostLocation`, `lastPostAt`, `theme`, `profileLayout`, `feedConfig`, `stats` | Unique: `username`, `usernameLower`, `email`; Indexed: `emailLower`, `shadowBanned` | User-owned erasure via `DELETE /api/v1/auth/me` |
| `Post` | `posts` | `authorId`, `communityId`, `type`, `title`, `body`, `images`, `location`, `feedLocation`, `hideExact`, `place` (`city`, `cityKey`, `state`, `country`, `countryCode`), `tags`, `warnings`, `tier`, `meter`, `hotScore`, `underReview`, `velocityFrozen`, `shadowBannedAuthor`, `removed` | `2dsphere`: `location`, `feedLocation`; City compounds (`place.cityKey + place.countryCode + {createdAt \| meter.score \| hotScore} + _id`); Country compounds (`tier + place.countryCode + {createdAt \| meter.score \| hotScore} + _id`); Legacy (`place.city/country`, `tier + place.country`); `communityId + createdAt`; `authorId + createdAt`; Indexed: `place.cityKey`, `place.countryCode`, `hotScore`, `velocityFrozen`, `shadowBannedAuthor` | `pre('save')` keeps `feedLocation`, `cityKey`, `countryCode` in sync |
| `Vote` | `votes` | `userId`, `postId`, `value` (`1 \| -1`) | Unique `{ userId: 1, postId: 1 }`; `{ postId: 1 }` | One vote per user/post; purged on `DELETE /auth/me` |
| `Reaction` | `reactions` | `userId`, `postId`, `type` (`mind_blown`, `eyebrow_raise`, `cursed`, `legendary`), `weight`, `createdAt` | Unique `{ userId: 1, postId: 1 }`; `{ postId: 1, type: 1 }` | +5 Oddometer score weight; purged on `DELETE /auth/me` |
| `Comment` | `comments` | `postId`, `authorId`, `parentId`, `body`, `edited`, `editedAt`, `shadowBannedAuthor`, `removed` | `{ postId: 1, createdAt: 1 }`; `{ parentId: 1 }`; Indexed: `shadowBannedAuthor` | Soft-delete preserves thread tree continuity |
| `PostCommenter` | `postcommenters` | `postId`, `userId`, `weightApplied`, `createdAt` | Unique `{ postId: 1, userId: 1 }`; Indexed: `postId`, `userId` | Ensures max 1 unique commenter bonus (+3) per user/post |
| `Community` | `communities` | `name`, `slug`, `description`, `iconUrl`, `scope`, `place`, `center`, `rules`, `flairs`, `memberCount`, `createdBy` | Unique `slug`; `{ place.city, place.country }`; Sparse `2dsphere` `center`; Text index `{ name, description }` | Campus chapters & local city hubs |
| `Membership` | `memberships` | `userId`, `communityId`, `role` (`member`, `moderator`, `owner`) | Unique `{ userId: 1, communityId: 1 }`; `{ communityId: 1 }` | Purged + decrements `Community.memberCount` on account delete |
| `Visit` | `visits` | `postId`, `userId`, `photoUrl`, `note`, `location`, `verified`, `spotStatus` | Unique `{ postId: 1, userId: 1 }`; `{ userId: 1, createdAt: -1 }` | 50m GPS check-in & Then-and-Now status proof |
| `Report` | `reports` | `targetType` (`post`, `comment`, `user`), `targetId`, `reporterId`, `reason`, `details`, `status`, `weight`, `resolvedBy`, `resolvedAt`, `resolutionNote` | Unique `{ reporterId: 1, targetType: 1, targetId: 1 }`; `{ status: 1, createdAt: -1 }` | Reporter weight auto-fuzzes post when reaching `REPORT_FUZZ_THRESHOLD` |
| `Notification` | `notifications` | `userId`, `actorId`, `type` (`comment`, `reply`, `visit`, `tier_up`, `nearby_find`, `mention`), `postId`, `dedupeKey`, `data`, `read`, `createdAt` | `{ userId: 1, createdAt: -1, _id: -1 }`; `{ userId: 1, read: 1 }`; Unique partial `dedupeKey` | **30-day TTL** on `createdAt` (`expires: 30 * 86400`) |

### Security, Infrastructure & Migration Collections

| Model | Collection | Key Fields | Indexes & Constraints | Retention / Notes |
| --- | --- | --- | --- | --- |
| `RefreshToken` | `refreshtokens` | `tokenHash`, `userId`, `familyId`, `expiresAt`, `replacedBy`, `revokedAt`, `revoked` | Unique `tokenHash`; Indexed: `userId`, `familyId` | **TTL** on `expiresAt` (`expireAfterSeconds: 0`) |
| `EmailToken` | `emailtokens` | `userId`, `tokenHash`, `type` (`verify_email`, `reset_password`), `expiresAt`, `usedAt` | Unique `tokenHash`; Indexed: `userId`, `type` | **TTL** on `expiresAt` (`expireAfterSeconds: 0`) |
| `IdempotencyKey` | `idempotencykeys` | `key`, `userId`, `route`, `endpoint`, `requestHash`, `inProgress`, `status`, `statusCode`, `responseBody`, `lockedAt` | Unique `{ userId: 1, key: 1 }` | **24h TTL** on `createdAt` (`expireAfterSeconds: 86400`) |
| `RateLimit` | `ratelimits` | `key`, `hits`, `resetAt` | Unique `key` | **TTL** on `resetAt` (`expires: 0`) |
| `AuditLog` | `auditlogs` | `actorId`, `action`, `targetType` (`post`, `comment`, `user`, `report`, `config`), `targetId`, `reason`, `meta`, `createdAt` | `{ targetType: 1, targetId: 1, createdAt: -1 }`; Indexed: `actorId`, `action`, `targetId`, `createdAt` | Persistent moderation/admin audit trail |
| `JobLock` | `joblocks` | `name`, `lockedUntil`, `owner`, `updatedAt` | Unique `name`; Indexed: `lockedUntil` | Prevents duplicate concurrent scheduled jobs |
| `SchemaVersion` | `schemaversions` | `version`, `name`, `appliedAt` | Unique `version` | Tracks the 3 migrations in [`backend/migrations/`](../backend/migrations/) |

---

## 2. Campus Activity Model & Atlas M0 Budget

MongoDB Atlas **M0** provides **512 MB storage**, **500 concurrent connections**, shared RAM, and **100 CRUD ops/sec** burst comfort before latency rises. Modeling a single-campus semester launch (`200–1,000` monthly active students, `30–120` DAU):

| Resource | Estimated Campus Usage (6 Months) | Atlas M0 / Vercel Ceiling | Margin |
| --- | --- | --- | --- |
| **Posts & Comments** | `~1,500` posts (`~3 KB` avg = `4.5 MB`) + `~6,000` comments (`~0.8 KB` = `4.8 MB`) | `512 MB` total DB + index size | `< 2%` |
| **Visits, Votes, Reactions** | `~25,000` interaction docs (`~0.4 KB` = `10 MB`) | `512 MB` | `< 3%` |
| **Ephemeral TTL Collections** | `RateLimit`, `IdempotencyKey`, `Notification` (30d), `RefreshToken`, `EmailToken` (`~5–15 MB` steady state) | `512 MB` | Self-pruning via TTL |
| **Index Footprint** | `~35–60 MB` (driven mainly by 2 `2dsphere` + 11 `Post` compound/legacy indexes) | Included in `512 MB` quota | Monitor via [`storageReport.js`](../backend/scripts/storageReport.js) (`400 MB` warn) |
| **DB Connections** | `Vercel maxPoolSize: 5` per warm lambda (`10–25` warm functions peak = `50–125` conns) | `500` concurrent connections | `4x+` headroom |
| **Polling Load** | `Navbar` polls `/notifications/unread-count` every `60s` while tab is visible (vs full list every `30s`) | Vercel Hobby invocation & bandwidth limits | `> 75%` reduction in poll bandwidth |

---

## 3. Optimizations Shipped on Branch `ham1`

1. **Cold-Start Connection Coalescing ([`backend/db.js`](../backend/db.js))**: Concurrent requests on a cold Vercel container share a single `connectPromise` instead of opening duplicate connection pools, with `maxPoolSize: 5` under `process.env.VERCEL`.
2. **Deferred Author `$lookup` in `GET /posts/nearby` ([`backend/routes/posts.js`](../backend/routes/posts.js))**: `$lookup` + `$unwind` against `users` was moved *inside* `$facet.data` **after** `$skip` and `$limit` instead of joining every post in radius before pagination.
3. **Lightweight Unread Notification Polling ([`backend/routes/notifications.js`](../backend/routes/notifications.js) + [`Navbar.jsx`](../frontend/src/components/Navbar.jsx))**: Added `GET /api/v1/notifications/unread-count` returning `{ unreadCount }` via `.countDocuments({ userId, read: false })`, polled at `60s` and paused automatically when `document.hidden` is true.
4. **In-Memory Caches Capped for Serverless RAM**:
   - `userCache` in `middleware/auth.js`: capped at `1,000` entries (30s TTL).
   - `memoryStore` in `middleware/rateLimiter.js`: capped at `2,000` keys.
   - `compromisedFamilies` in `services/token.js`: capped at `2,000` IDs.
   - `postInteractions` & `countryThresholdCache` in `services/meter.js`: capped at `2,000` post keys and `200` country codes (`5 min` TTL, bypassed when `NODE_ENV === 'test'`).
5. **Feed Projections, Cursor Composition & `$geoNear` Rules ([`backend/routes/feed.js`](../backend/routes/feed.js), [`feedRuleInterpreter.js`](../backend/services/feedRuleInterpreter.js))**:
   - `GET /feed/home` default mode uses `FEED_PROJECTION` (includes `communityId`, skips heavy `editHistory`/`updates`), `encodeCursor` / `$and` cursor predicates without clobbering `$or`, and supports `sort=distance` via `$geoNear` on `feedLocation`.
   - `interpretFeedRules` evaluates `maxDistanceKm` and `distance` sort inside MongoDB `$geoNear` on `feedLocation` rather than fetching unindexed documents.
6. **Batched Hot-Score Refresh ([`backend/services/scheduler.js`](../backend/services/scheduler.js))**: Unified hot decay math with `calculateHotScore`, uses `.lean()` + `Post.bulkWrite`, and raised default standalone `intervalMs` to `6h` (`21600000 ms`).
7. **Bounded Read Queries**: `GET /posts/:id/visits` limited to `100` rows; `GET /users/:username/posts` limited to `100` rows.

---

## 4. User-Owned Database & Free-Tier Setup Checklist

> **Important Boundary**: The automated engineering changes on branch `ham1` **never** modified, seeded, migrated, or queried any live MongoDB Atlas cluster, Vercel project, or `.env` file. Complete the steps below under your own accounts before launching.

### A. MongoDB Atlas M0 (Manual / User-Owned Actions)
1. **Provision Cluster**: Create a free **M0** Sandbox cluster (`oddspot` database) in the region closest to your Vercel Functions (`iad1` / US-East or nearest campus region).
2. **Database User & Network**: Create a least-privilege DB user (`readWrite` on `oddspot`) and configure Atlas Network Access (`0.0.0.0/0` only alongside a strong password + TLS if deploying from Vercel dynamic IPs, until NAT/peering is used).
3. **Validate Env, Sync Indexes & Apply Validators** *(against your live `MONGODB_URI`)*:
   - Keep the **exact 3 files** in [`backend/migrations/`](../backend/migrations/) (`001_initial_indexes.js`, `002_backfill_feed_location_and_place_keys.js`, `003_apply_collmod_validators.js`) intact.
   - Run:
     ```bash
     cd backend
     npm run preflight                      # Zero-DB check of env secrets & config
     MONGODB_URI="<your-atlas-uri>" npm run db:sync
     MONGODB_URI="<your-atlas-uri>" node scripts/applySchemaValidation.js
     ```
4. **Seed Your Flagship Campus Chapter & Starter Spots (Optional)**:
   ```bash
   cd backend
   npm run seed:campus -- --dry-run --campus "Your Campus" --city "City" --country "United States" --lat 37.8719 --lng -122.2585
   MONGODB_URI="<your-atlas-uri>" npm run seed:campus -- --campus "Your Campus" --city "City" --country "United States" --lat 37.8719 --lng -122.2585 --admin-email "you@campus.edu" --admin-password "<strong-password>"
   ```
5. **Monitor Storage Budget Weekly**:
   ```bash
   cd backend
   MONGODB_URI="<your-atlas-uri>" node scripts/storageReport.js
   ```
6. **Post-Launch Atlas Optimizations (At Your Discretion)**:
   - **Prune Legacy Indexes**: Once no legacy queries filter on un-normalized `place.city`/`place.country`, inspect index usage (`$indexStats`) in Atlas and drop the 3 legacy compatibility indexes on `posts` (`place.city_1_place.country_1_createdAt_-1`, `place.city_1_place.country_1_meter.score_-1`, `tier_1_place.country_1_meter.score_-1`) to reclaim index RAM.
   - **Optional `AuditLog` TTL**: If `auditlogs` grows beyond ~50 MB after months of moderation, decide on an archival export (`jsonBackupRestore.js`) or add an `expireAfterSeconds` policy in `AuditLog.js`.

### B. Vercel Deployment & Required Environment Variables
Deploy **Frontend** (`Root Directory: frontend`, uses [`frontend/vercel.json`](../frontend/vercel.json)) and **Backend** (`Root Directory: backend`, uses [`backend/vercel.json`](../backend/vercel.json) -> [`backend/api/index.js`](../backend/api/index.js)):

| Project | Variable | Required? | Recommended Free-Tier Value / Notes |
| --- | --- | --- | --- |
| **Backend** | `MONGODB_URI` | Required | Atlas M0 SRV string for `oddspot` |
| **Backend** | `NODE_ENV` | Required | `production` |
| **Backend** | `JWT_SECRET` | Required | Cryptographic random string (`>= 32` chars) or `JWT_SECRETS` JSON keyring |
| **Backend** | `FUZZ_SECRET` | Required | Independent random string (`>= 32` chars) for coordinate HMAC fuzzing |
| **Backend** | `FRONTEND_URL` | Required | Exact Vercel frontend URL (comma-separated if custom domain + `.vercel.app`) |
| **Backend** | `TRUST_PROXY` | Recommended | `1` (so rate limiters see real client IP behind Vercel edge proxy) |
| **Backend** | `CRON_SECRET` | Recommended | Random secret (`>= 16` chars) protecting `POST /api/v1/cron/maintenance` |
| **Backend** | `RESEND_API_KEY` / `MAIL_FROM` | Optional | Resend free-tier API key & sender address (falls back to console when unset) |
| **Backend** | `METRICS_TOKEN` | Recommended | Random bearer token if scraping `/metrics` in production |
| **Backend** | `UPLOAD_PROVIDER` | Optional | `allowlist` (default, `$0`) · `cloudinary` · `r2` |
| **Backend** | `IMAGE_HOST_ALLOWLIST` | Optional | Comma-separated hostnames (e.g. `res.cloudinary.com,images.unsplash.com`) |
| **Backend** | `GEOCODER_ENABLED` | Optional | Keep `false` unless you configure a compliant geocoding endpoint |
| **Frontend** | `VITE_API_URL` | Required | `https://<your-backend>.vercel.app/api` |
| **Frontend** | `VITE_CARTO_API_KEY` | Optional | Carto / tile key if using Carto Voyager basemap |
| **Frontend** | `VITE_CAMPUS_*` | Optional | `VITE_CAMPUS_NAME`, `VITE_CAMPUS_CITY`, `VITE_CAMPUS_COUNTRY`, `VITE_CAMPUS_LAT`, `VITE_CAMPUS_LNG`, `VITE_CAMPUS_RADIUS_M`, `VITE_CAMPUS_SECTORS` |

### C. Optional Free-Tier Add-Ons (Enabled via Config)
- **EXIF-Stripped Image Uploads**: Enable `UPLOAD_PROVIDER=cloudinary` (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) with `fl_strip_profile` transformation (wired in `CreatePost.jsx` multipart POST uploads) or Cloudflare R2 (`UPLOAD_PROVIDER=r2` + Worker EXIF stripper) before allowing raw phone uploads.
- **Transactional Email**: [`backend/services/mailer.js`](../backend/services/mailer.js) already includes a zero-dependency **Resend** adapter (`RESEND_API_KEY` + `MAIL_FROM`), falling back to console logging until configured.
- **Scheduled 6h Maintenance Cron**: Set `CRON_SECRET` in Vercel Backend and add GitHub repository variable `ODDSPOT_API_URL` (`https://<your-backend>.vercel.app/api`) + secret `CRON_SECRET` so [`.github/workflows/maintenance-cron.yml`](../.github/workflows/maintenance-cron.yml) invokes `POST /api/v1/cron/maintenance` every `6h`.
- **Distributed Cache / Rate Limit Offload**: If Atlas M0 CRUD throughput ever spikes due to `RateLimit` hits under viral campus traffic, swap the store inside [`backend/middleware/rateLimiter.js`](../backend/middleware/rateLimiter.js) to **Upstash Redis** free tier (`500K commands/mo`).
