# ARC-TRACK

Unified workforce attendance, field crew overtime, advances/loans, and weekly Saturday payroll PWA by **Arcvis** — combining **ARC-CORE** (Office & OJT attendance) and **ARC-VISION** (Construction Sites & Field Payroll) on one shared backend, PostgreSQL/SQLite vault, single executive sign-on, and cohesive design language.

## Key Architecture

- **Explicit Division Launcher (`Welcome` Portal)**: Users choose **ARC-CORE** (QR Badge + 3D Live Face ID for office & OJT workers) or **ARC-VISION** (Site Manager sign-in with Supervisor ID + Passcode + 3D Face ID + Live Site Photo), plus a single **Admin Sign In** button for executives.
- **Single CEO Sign-On & Live Switcher (`All` | `CORE` | `VISION`)**: Administrators authenticate once and switch dynamically across `All` (Executive Command Center & Unified Approvals Inbox), `CORE` (Office Directory, Attendance Tracker, Leave/Late Requests, Weekly/Monthly/Yearly Reports), and `VISION` (Field Sites, Crew Directory, Biometric Tracker, OT/Advances/Loans, Saturday Payroll Excel Sheet & CSV Export).
- **Strictly Separate Rosters**: CORE (`cw*`, `at_core_*` tables) and VISION (`s-*`/`vw-*`, `at_vision_*` tables) never commingle workers or attendance rules, while sharing biometric guards, media vault (`at_photos`), sessions (`at_sessions`), and organization settings.

## Development & Deployment

```bash
pnpm install
pnpm dev       # Vite + arc-track-backend dev server on $PORT (default 8443)
pnpm typecheck # TypeScript verification across src/, shared/, and server/
pnpm build     # Production build into dist/ + copies @vladmandic/face-api model weights
pnpm start     # Standalone production HTTP server (server/index.ts)
```

### Supabase Setup (Recommended Cloud Database + Photo Storage)

ARC-TRACK integrates natively with **Supabase PostgreSQL** and **Supabase Storage**:

1. **Create a Supabase Project** in the **Singapore (`ap-southeast-1`)** region for lowest latency in the Philippines.
2. **Database (`DATABASE_URL`):**
   - Open **Supabase Dashboard → Connect → Session Pooler** (or **Transaction Pooler**, hostname `*.pooler.supabase.com`). Copy that URI and set it as `DATABASE_URL` (standard IPv4 hosts such as Render and Railway cannot reach the direct IPv6 `db.<ref>.supabase.co:5432` host).
   - The server auto-creates all 14 `at_*` tables, enables Row Level Security (RLS), and revokes `anon`/`authenticated` PostgREST table grants on startup. You can also run `supabase/schema.sql` manually in the Supabase SQL Editor.
3. **Private Photo Bucket (`SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`):**
   - Open **Supabase Dashboard → Project Settings → API** (or **API Keys**) and set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET=arc-track-photos`.
   - When configured, biometric Face ID captures, arrival/checkout proofs, site check-ins, and before/after overtime photos are offloaded into the private `arc-track-photos` bucket (with graceful inline DB fallback if Storage is ever unreachable).

### Environment Variables

See `.env.example` for the full template:

- `PORT` — HTTP port (default `8443`)
- `DATABASE_URL` — PostgreSQL connection string (Supabase Pooler `*.pooler.supabase.com` recommended). Also checks `EXTERNAL_DATABASE_URL`, `POSTGRES_URL`, and `SUPABASE_DB_URL`. When unset, falls back cleanly to local SQLite WAL (`ARC_TRACK_DATA_DIR` / `data/arc-track.db`).
- `SUPABASE_URL` — Project API URL (`https://<project-ref>.supabase.co`) for private audit photo storage.
- `SUPABASE_SERVICE_ROLE_KEY` — Server-side service role / secret key used exclusively by the Node backend (also accepts `SUPABASE_SECRET_KEY`). Never expose this in `VITE_*`.
- `SUPABASE_STORAGE_BUCKET` — Private bucket name (default `arc-track-photos`).
- `ARC_TRACK_DATA_DIR` — Custom directory for local SQLite file persistence.
