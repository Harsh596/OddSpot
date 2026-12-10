# OddSpot

> **Campus & Hyperlocal Weird-Spot Discovery Network** — Find, verify, and explore unusual places around your campus and city with privacy-first GPS mechanics.

OddSpot pairs an interactive map and community chapters with real-world physical exploration loops: **300m Arrival Reveal**, **50m Verified GPS Check-Ins**, **Then & Now** condition photos, HMAC coordinate fuzzing (`150m–400m`), and the **Oddometer** progression engine.

---

## Architecture at a Glance (Serverless Free Tier)

| Layer | Technology | Target Host |
| --- | --- | --- |
| **Frontend** | React 19, Vite 8, React Router, Leaflet | Vercel Static / Edge Network |
| **Backend API** | Node.js 22, Express 5 (`backend/api/index.js`) | Vercel Serverless (`@vercel/node`) |
| **Database** | MongoDB 7+ (`Mongoose` with `2dsphere` GeoJSON indexes) | MongoDB Atlas **M0** (512 MB, 500 conn) |
| **Media (Optional)** | HTTPS Allowlist URLs (zero cost) or Pre-signed R2 / Cloudinary | Cloudflare R2 / Cloudinary Free Tier |
| **Email (Optional)** | Console / Dry-run in dev; SMTP / Resend in prod | Resend Free Tier (`3,000/mo`) |

---

## Quick Start (Local Development)

### 1. Backend
```bash
cd backend
cp .env.example .env   # Configure MONGODB_URI, JWT_SECRET (>=32 chars), FUZZ_SECRET (>=32 chars)
npm install
npm run dev            # http://localhost:5001
```

### 2. Frontend
```bash
cd frontend
cp .env.example .env   # VITE_API_URL=http://localhost:5001/api
npm install
npm run dev            # http://localhost:5173
```

### 3. Tests & OpenAPI Spec
Backend tests run strictly against ephemeral `mongodb-memory-server` replica sets and **never** touch your live Atlas database:
```bash
cd backend
env -u MONGODB_URI npm test          # Full integration & redteam suite (node --test)
env -u MONGODB_URI npm run test:smoke # End-to-end API smoke test
npm run openapi:generate             # Regenerate docs/openapi.json & backend/docs/openapi.json
```

---

## Documentation Suite

| Document | Scope |
| --- | --- |
| [**Idea, Workflow & Audit Matrix**](docs/IDEA_AND_WORKFLOW.md) | Campus-first launch concept, end-to-end user & moderation workflows, complete flaw-to-fix table, and campus feature additions |
| [**System Architecture**](docs/ARCHITECTURE.md) | Vercel serverless handler, connection coalescing, auth & Web Locks token rotation, Oddometer anti-abuse, frontend module map |
| [**Database, Optimization & User Checklist**](docs/DATA_AND_OPTIMIZATION.md) | All 18 MongoDB collections, campus load/M0 budget math, shipped query optimizations, and step-by-step cloud/DB setup actions |
| [**Security & Operations Runbook**](docs/SECURITY.md) | Coordinate privacy, XSS/CSRF/injection controls, shadow-ban/moderation hierarchy, and incident response procedures |
| [**Cookie Auth Migration Plan**](docs/COOKIE_AUTH_PLAN.md) | Target `__Host-` `httpOnly` cookie session design, CSRF protections, and phased cutover plan for custom domains |
| [**Campus Execution Plan (Roadmap)**](docs/ROADMAP.md) | Phased 4-stage rollout from Atlas M0 / Vercel preview to Campus Alpha, Public Launch, and Multi-Campus scale |
| [**OpenAPI Specification**](docs/openapi.json) | Machine-readable OpenAPI 3.1.0 contract synced with `/api/v1/openapi.json` |
| [**Engineering Worklog**](WORKLOG.md) | Historical security milestones and branch `ham1` remediation log |