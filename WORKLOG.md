# OddSpot Engineering Worklog

> Navigation: [README](README.md) · [Idea & Workflow](docs/IDEA_AND_WORKFLOW.md) · [Architecture](docs/ARCHITECTURE.md) · [Data & Checklist](docs/DATA_AND_OPTIMIZATION.md) · [Security](docs/SECURITY.md) · [Roadmap](docs/ROADMAP.md)

## Baseline Architecture & Security Audit Notes

- **Password Hashing**: User passwords are hashed using `bcrypt`, which is Blowfish-derived/Eksblowfish with a per-password cryptographic salt and configurable work factor (`BCRYPT_ROUNDS`), alongside `tokenVersion` and `passwordChangedAt` session revocation controls.
- **API & Verification Suite Evolution**: Automated verification started with foundational integration checks and the end-to-end smoke test suite evolved to 32 checks (from 23 initial checks) alongside phased security, concurrency, transaction, OpenAPI contract, and red-team regression suites under `backend/test/`.
- **Database Schema & Migrations**: Core schema uses 18 Mongoose models backed by MongoDB `2dsphere` GeoJSON indexes, TTL cleanups, `collMod` `$jsonSchema` validation (`backend/scripts/applySchemaValidation.js`), and the 3 tracked migrations in `backend/migrations/`.

## Branch `ham1` — Serverless Free-Tier & Campus Launch Remediation

1. **Serverless Hardening**: Added `@vercel/node` entrypoint (`backend/api/index.js`), cold-start `connectPromise` coalescing (`maxPoolSize: 5` on `VERCEL`), and Node 22 alignment across CI and Docker.
2. **Privacy, Security & Feed Fixes**: Eliminated reveal distance leaks and duplicate-check hidden-spot oracles, added `revealLimiter`/`visitLimiter`, enforced `tokenVersion`/`passwordChangedAt` checks in `optionalAuth`, added `DELETE /api/posts/:id`, implemented `$geoNear` home feed distance sorting and rule bounds, guarded shadow-banned visits/comments, added `POST /api/v1/mod/posts/:id/velocity` and `GET /api/v1/notifications/unread-count`, and synced OpenAPI 3.1.0 contracts.
3. **Frontend Recovery & Safety**: HTML-escaped Leaflet popup/marker templates, gated demo login helper behind `import.meta.env.DEV`, serialized cross-tab token refresh via `navigator.locks`, switched badge polling to lightweight `/notifications/unread-count`, and wired live UI flows across `PostDetail`, `SettingsPage`, `ProfilePage`, `CreatePost`, `HomePage`, `ExplorePage`, `RandomPage`, and `CommunityDetailPage`.
4. **Documentation Suite**: Consolidated an Option B documentation set (`README.md` + `docs/`) with campus-first workflows, Atlas M0 capacity modeling, user-owned DB/cloud setup steps, and a 4-phase execution plan.
