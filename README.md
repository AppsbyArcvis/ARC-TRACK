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

### Environment Variables

- `PORT` — HTTP port (default `8443`)
- `DATABASE_URL` — PostgreSQL connection string (`at_*` relational schema with advisory transaction locking). When omitted, falls back cleanly to local SQLite WAL storage at `ARC_TRACK_DATA_DIR` / `data/arc-track.db`.
- `ARC_TRACK_DATA_DIR` — Custom directory for local SQLite file persistence.
