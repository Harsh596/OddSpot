# OddSpot — Idea, Workflow & Remediation Audit

> Navigation: [README](../README.md) · [Architecture](ARCHITECTURE.md) · [Database & Checklist](DATA_AND_OPTIMIZATION.md) · [Security](SECURITY.md) · [Roadmap](ROADMAP.md) · [OpenAPI](openapi.json)

## 1. Campus-First Launch Thesis

Location-based discovery apps frequently fail at global scale because an empty map kills Day-1 retention. Launching OddSpot as a **campus-first hyperlocal network** resolves the cold-start problem by concentrating initial scouts, creators, and physical foot traffic within a walkable `1–5 km` radius:

- **Natural GPS Check-In Utility**: OddSpot's `300m` proximity reveal and `50m` verified visit loop shine on a dense campus where students regularly walk past hidden courtyard murals, rooftop astronomy domes, historic plaques, basement acoustics, and quirky club installations.
- **Privacy & Safety Guardrails**: Sensitive areas (e.g., utility corridors, quiet residential edges, restricted labs) support `hideExact: true`, automatically displacing public feed coordinates via deterministic HMAC-SHA256 polar fuzzing (`150m–400m` circle) while preserving real `50m` on-site verification.
- **Zero-Cost Entry**: Running frontend + Express API on Vercel Hobby + MongoDB Atlas **M0** allows validating genuine campus product-market fit before provisioning paid infrastructure.

---

## 2. Core User & Moderation Workflows

```mermaid
flowchart TD
  A["Scout Opens App (Home / Explore Map)"] --> B{"Location & Feed Mode"}
  B -->|Explore Radar| C["GET /posts/nearby ($geoNear on feedLocation)"]
  B -->|Home Default or Rules| D["GET /feed/home + FeedRuleBuilder ($geoNear if lat/lng)"]
  C --> E["Leaflet Cluster -> SVG Pin or 400m Fuzzed Circle"]
  D --> E
  E --> F["Open Spot Dossier (PostDetail)"]
  F --> G{"hideExact == true?"}
  G -->|Yes & Within 300m| H["POST /posts/:id/reveal (Session-Only Exact Unlock)"]
  G -->|No / Public| I["Navigate / Inspect Spot"]
  H --> I
  I -->|Within 50m| J["POST /posts/:id/visit (Impossible-Speed Check + Proof Photo)"]
  J --> K["Then & Now Gallery + Oddometer (+4 Score)"]
  K -->|Score >= Dynamic P80 Country Threshold| L["Tier Ratchet -> 'country' Showcase Tier"]
  F -->|Abuse or Safety Issue| M["ReportModal -> Auto-Fuzz at Threshold -> Mod Queue"]
```

### Workflow Highlights Updated in Branch `ham1`
1. **Spot Publishing (`CreatePost.jsx` -> `POST /api/v1/posts`)**:
   - Interactive `OddspotMap` picker is always visible (`onMapClick` sets `latitude`/`longitude`), alongside GPS detection.
   - Pre-generated `postId` is passed into `fuzzLocation(coords, postId)` so `feedLocation` matches the Mongoose `pre('save')` seed on insert.
   - Optional campus **Community Chapter** dropdown links spots to campus groups cleanly (and accepts `#/create?community=<slug>` from `CommunityDetailPage`).
   - File upload triggers hidden `<input type="file">` with `{ mimeType, sizeBytes, purpose: 'post_image' }` against `/uploads/sign` and cleanly falls back to allowlisted HTTPS URLs / curated samples when cloud upload storage is not yet enabled.
2. **Real-World Arrival & Check-In (`PostDetail.jsx` -> `/reveal` & `/visit`)**:
   - Fixed `PostDetail` to connect every modular widget (`SafeVisitBanner`, `ImageGallery`, `RichText`, `OddometerGauge`, `ReactionBar`, `VisitActionPanel`, `ThenAndNowGallery`, `OddspotMap`, `CommentThread`, `ReportModal`) to real backend state instead of static mock dossiers.
   - Coordinate display respects GeoJSON `[lng, lat]` -> Leaflet `[lat, lng]` ordering across detail maps, visit maps, and `ProfilePage`.
3. **Personalized Discovery & Campus Navigation**:
   - `HomePage` passes granted GPS `lat`/`lng` into `/feed/home` so `FeedRuleBuilder` `maxDistanceKm` and `distance` sort execute in MongoDB `$geoNear`.
   - `HomePage` and `ExplorePage` expose cursor / total-aware **Load More** pagination and real `post.meter.visits` counts.
   - `RandomPage` loads from `GET /feed/random` with `GET /feed/home` fallback rather than fanning out 10 separate per-community requests.

---

## 3. Codebase & Architecture Audit — Flaws Found vs. Fixes Landed (`ham1`)

| Area | Flaw / Gap Audited | Impact Before Fix | Resolution Implemented on `ham1` |
| --- | --- | --- | --- |
| **Serverless Entry** | `backend/vercel.json` targeted `server.js` directly without guaranteeing `connect()` before request execution | Cold starts in Vercel could query before MongoDB connected | Created [backend/api/index.js](../backend/api/index.js) and routed `backend/vercel.json` to it |
| **Cold-Start Pooling** | `backend/db.js` lacked an in-flight `connectPromise` lock and used `maxPoolSize: 10` | Parallel requests on cold lambda could spawn duplicate pools | Added `connectPromise` coalescing + `maxPoolSize: 5` on `VERCEL` |
| **Filter Sanitization** | `db.js` enabled `sanitizeFilter: true` while `pre` hook wrapped every nested `$` key in `mongoose.trusted()` | False sense of sanitization + per-query recursion overhead | Explicitly documented Zod/route validation and removed the self-defeating hook |
| **Location Oracle & Leaks** | `POST /:id/reveal` 403 returned `(current distance: Xm)` and fired `notifyVisit`; `POST /posts` 20m duplicate check included hidden spots + unguarded `'test_chk post'` bypass | Attackers could triangulate `hideExact` spots via reveal errors or duplicate probes | Removed distance from 403, removed false `notifyVisit`, excluded strangers' `hideExact` spots from duplicate check, gated test bypass to non-prod |
| **Rate Limits & Abuse** | `/reveal` and `/visit` lacked limiters; new users (`trust: 0`) got halved (`0.5x`) rate limits; velocity surge ran extra write | Brute-force GPS probing and unfair throttling of campus signups | Added `revealLimiter` & `visitLimiter`; treated `trust === 0` as neutral `1.0`; folded `velocityFrozen` + `underReview` into atomic surge update |
| **Feed Integrity** | `buildFeedFilter` overwrote `filter.$or` during cursor pagination; `/home` ignored `sort` cursor keys & omitted `FEED_PROJECTION`; `underReview` appeared in public feeds; `feedRuleInterpreter` ignored `maxDistanceKm` | Shadow-banned posts leaked when paging; flagged spots visible; cursor skips on `hot`/`top` | Composed cursor `$or` inside `$and`; unified `/home` cursor + `FEED_PROJECTION`; filtered `underReview` unless staff; implemented `$geoNear` rules |
| **Auth & Privacy** | `optionalAuth` skipped `tokenVersion`/`passwordChangedAt` checks; `DELETE /me` left orphaned Votes/Reactions/Visits/Memberships; `GET /:username/posts` skipped privacy filters; unbounded in-memory Maps | Logged-out sessions lingered on optional endpoints; incomplete GDPR erasure; slow lambda bloat | Enforced revocation checks in `optionalAuth`; purged all user-linked records in `DELETE /me` + `Community.memberCount`; capped all in-memory Maps/Sets |
| **Frontend XSS & Regressions** | `OddspotMap` interpolated unescaped titles/URLs in Leaflet HTML; `Login` showed demo creds in prod; multi-tab refresh raced single-use tokens; `Navbar` polled full notifications every 30s; `PostDetail`/`Settings`/`Profile` had mock data & 10 orphaned components | Stored XSS risk on map popups, accidental session invalidation across tabs, broken user pages | HTML-escaped Leaflet pins/popups + `https:` URL guard; gated demo banner behind `import.meta.env.DEV`; added `navigator.locks` mutex; switched Navbar to `/notifications/unread-count` (60s, visibility-paused); restored all 3 pages & `CreatePost` |
| **Moderation & Ops** | `ban_reporter` bypassed mod-vs-admin hierarchy; `/admin/users` unescaped `$regex`; `admin` could self-demote; `scheduler.js` used mismatched `hotScore` math; `reconcileCounters.js` overwrote `velocityFrozen` scores | Privilege escalation, ReDoS risk, broken hot decay, thawed velocity traps | Enforced hierarchy checks, escaped search regex, blocked self-demotion, unified `calculateHotScore` + `bulkWrite`, preserved frozen scores |

---

## 4. Planned Campus Enhancements (Post-Alpha)

1. **Campus Sectors & Boundaries**: Pre-configure campus presets (e.g. Main Quad, Hostel Blocks, Science Annex) in `ExplorePage` so first-time students immediately jump to active spots without manual search.
2. **Campus Orientation Quests**: Seasonal curated checklists ("Visit 5 Weird Landmarks During Orientation Week") built atop `Visit` proofs and custom `badges`.
3. **Offline-Resilient Draft & Low-Connectivity Mode**: Cache spot text notes locally when subterranean campus basements drop signal and queue submission on reconnect.
4. **QR / Placard Hybrid Check-In (Optional Phase 2)**: For indoor spots with poor GPS lock (e.g., basement murals), allow signed rotating placard codes vetted by campus moderators.
