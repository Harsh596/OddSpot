# OddSpot — 4-Phase Campus Execution Plan (Roadmap)

> Navigation: [README](../README.md) · [Idea & Workflow](IDEA_AND_WORKFLOW.md) · [Architecture](ARCHITECTURE.md) · [Database & Checklist](DATA_AND_OPTIMIZATION.md) · [Security](SECURITY.md) · [OpenAPI](openapi.json)

This execution plan targets a **campus-first launch** on **100% free-tier serverless infrastructure** (`Vercel Hobby` + `MongoDB Atlas M0`), with clear verification gates before moving from each phase to the next.

```mermaid
flowchart LR
  P0["Phase 0: Verify & Provision (Week 0)"] --> P1["Phase 1: Private Campus Alpha (Weeks 1-2)"]
  P1 --> P2["Phase 2: Open Campus Launch (Weeks 3-6)"]
  P2 --> P3["Phase 3: Multi-Campus & Scale Triggers (Month 2+)"]
```

---

## Phase 0 — Verification, Cloud Provisioning & Pre-Flight

**Goal**: Validate the `ham1` codebase online, provision zero-cost serverless infrastructure under your own accounts, and lock production secrets before inviting scouts.

| Task | Owner | Concrete Deliverable / Command |
| --- | --- | --- |
| **1. Merge & Online CI Verification** | Developer | Install deps & run full backend tests/frontend build in CI or online machine: `cd backend && npm ci && npm test && npm run test:smoke` and `cd frontend && npm ci && npm run lint && npm run build` |
| **2. Atlas M0 Cluster Setup** | Developer / Ops | Provision Atlas M0 (`oddspot`), create least-privilege DB user, sync indexes (`npm run db:sync`), apply schema validation (`node scripts/applySchemaValidation.js`) — see [Checklist](DATA_AND_OPTIMIZATION.md#4-user-owned-database--free-tier-setup-checklist) |
| **3. Two Vercel Projects** | Developer / Ops | Deploy `frontend/` (`VITE_API_URL`, optional `VITE_CARTO_API_KEY`) and `backend/` (`MONGODB_URI`, `NODE_ENV=production`, `JWT_SECRET`, `FUZZ_SECRET`, `FRONTEND_URL`, `TRUST_PROXY=1`) |
| **4. Cold-Start Smoke Check** | Developer | Hit `/api/v1/ready` (`db: "up"`), test signup -> email console log -> create campus spot on map -> 300m reveal -> 50m visit -> account delete round-trip |

**Exit Gate**: Zero failing automated tests, Vercel preview green, `/api/v1/ready` returns `200`, and no demo credential UI renders in production build.

---

## Phase 1 — Private Campus Alpha (`20–50` Scouts, Single Campus)

**Goal**: Prove core physical loop satisfaction (`Explore -> 300m Reveal -> 50m Check-In -> Oddometer`) inside one campus before opening public registration.

- **Seed Initial Campus Content**:
  - Create `1` flagship campus Community Chapter (e.g., `/c/your-campus`) and `10–15` high-quality starter spots (mix public landmarks and `hideExact: true` "secret nook" puzzles so testers try both workflows).
- **Zero-Cost Media & Moderation**:
  - Keep `UPLOAD_PROVIDER=allowlist` (zero external credentials) or curated starter hosts (`IMAGE_HOST_ALLOWLIST`).
  - Designate `1–2` trusted student moderators to triage `/mod` queues and verify `POST /api/v1/mod/posts/:id/velocity` controls.
- **Weekly Telemetry Check**:
  - Run `node backend/scripts/storageReport.js` once per week against M0.
  - Collect scout qualitative feedback on GPS accuracy in dorm/courtyard canyons and tune campus starter tags.

**Exit Gate**: `>= 50%` of scouts who open the map complete at least one verified `50m` visit; zero unhandled `5xx` spikes in Vercel function logs.

---

## Phase 2 — Open Campus Launch (`200–1,000` Students)

**Goal**: Expand across the entire campus with automated maintenance, EXIF-safe user photo uploads, and orientation engagement loops.

- **Turn On Free-Tier Managed Media**:
  - Configure **Cloudinary Free Tier** (`UPLOAD_PROVIDER=cloudinary` with `fl_strip_profile`) **or** **Cloudflare R2 Free Tier** (`UPLOAD_PROVIDER=r2` + EXIF-stripping Worker) so students upload spot and Then-and-Now photos straight from phones without leaking smartphone GPS EXIF tags.
- **Turn On Transactional Email**:
  - Plug **Resend Free Tier** (`3,000 emails/mo`) or SMTP into [`backend/services/mailer.js`](../backend/services/mailer.js) for verified signup and password resets.
- **Automated Serverless Maintenance Cron**:
  - Add a scheduled GitHub Actions job (every `6h`) calling a protected admin/ops script or running `refreshHotScoresJob` + `reconcileCounters.js` safely inside `JobLock` so serverless cold starts stay fast without missing decay ticks.
- **Campus Growth Features (Incremental on Existing Schema)**:
  - **Campus Sector Bookmarks**: Preset quad/hostel/library quick-jump chips in `ExplorePage`.
  - **Orientation Quests**: Tag seasonal spots (`orientation-week`) and award existing `User.badges` (`explorer-tier-1`, etc.) upon `N` verified visits.
  - **Offline Draft Queue**: Cache `CreatePost` notes/photos in `localStorage` when subterranean basements lose signal.

**Exit Gate**: Steady weekly active scouts (`>= 20%` of DAU), verified check-ins growing cleanly, and Atlas M0 storage still well below `380 MB`.

---

## Phase 3 — Multi-Campus Expansion & Scale-Up Triggers

Stay on free tier until real production telemetry hits any concrete threshold below:

| Telemetry Trigger | Bottleneck | Upgrade Action | Estimated Monthly Cost When Triggered |
| --- | --- | --- | --- |
| Atlas M0 storage `> 380 MB` (`storageReport.js`) after index pruning | WiredTiger cache & 512 MB cap | Archive old snapshots (`backup.sh`), drop legacy `Post` indexes, or upgrade Atlas **M10** | Paid Atlas tier (only when active across multiple campuses) |
| Peak DB connections `> 350` (`500` ceiling) | Vercel serverless fan-out | Verify `VERCEL` pool (`maxPoolSize: 5`), or move rate limiter & hot-city read cache to **Upstash Redis** | `$0` up to Upstash free tier (`500K cmds/mo`) |
| `RateLimit` Mongo writes saturate M0 IOPS | Atlas CPU bursts during campus event | Offload [`backend/middleware/rateLimiter.js`](../backend/middleware/rateLimiter.js) buckets from MongoDB to Upstash Redis | `$0` on Upstash free tier |
| Geocoding demand exceeds manual city input | Spot creation UX across towns | Enable paid/compliant forward+reverse geocoder adapter (`GEOCODER_ENABLED=true`) with edge caching | Usage-based / cached by `toCityKey` |
| Dedicated background workers needed | Vercel execution duration limits | Extract [`backend/services/scheduler.js`](../backend/services/scheduler.js) into a small always-on worker dyno/container sharing the same repo | Minimal worker tier |
