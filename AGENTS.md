# ARC-TRACK

Full-stack React + Vite + Tailwind CSS v4 + Node.js PostgreSQL / SQLite unified workforce attendance and payroll PWA by Arcvis, combining **ARC-CORE** (office & OJT attendance) and **ARC-VISION** (construction sites, overtime, advances/loans, and Saturday payroll) under one shared database, single CEO sign-on, and shared `@vladmandic/face-api` 128-D biometric/liveness guard.

## Development & Production Servers

- `pnpm dev` — Runs Vite dev server on `$PORT` (default `8443`) with `arc-track-backend` serving `/api/*` and `/face-models/*`.
- `pnpm typecheck` — TypeScript check across `src/`, `shared/`, and `server/`.
- `pnpm build` — Builds `dist/` and copies `@vladmandic/face-api` model weights into `dist/face-models/` plus generated icons.
- `pnpm start` — Runs standalone production HTTP server (`server/index.ts`) on `$PORT`.

## Project Structure

- `shared/biometrics.ts` — Shared 128-D cosine/Euclidean thresholds, 3D active parallax liveness, and consecutive-frame freeze detection (`isConsistentLiveTrack`)
- `shared/model.ts` — Strictly separated `core` and `vision` domain models, payroll/deduction schedules, and shared `Settings` / `CeoProfile` / `Bootstrap`
- `shared/seed.ts` — Independent `seedCoreSample` and `seedVisionSample` generators
- `shared/engine.ts` — Unified HTTP route engine (`/api/*`, `/api/core/*`, `/api/vision/*`), RBAC, server-side payroll release totals, leave attendance backfill, and ARC-CORE/ARC-VISION backup import
- `server/postgres.ts` — Relational PostgreSQL / Supabase (`pg`) schema (`at_*` tables with RLS hardening + IPv6 pooler error diagnostics + advisory lock transactions)
- `server/supabaseStorage.ts` — Supabase Storage REST adapter for offloading, hydrating, and pruning private verification photos (`supabase-storage:<bucket>/<id>`)
- `server/db.ts` — Local SQLite WAL persistence (`data/arc-track.db`)
- `server/storage.ts`, `server/api.ts`, `server/index.ts`, `server/auth.ts`, `server/icons.ts` — Unified HTTP, Supabase Storage orchestration & crypto layer
- `supabase/schema.sql` & `.env.example` — Manual idempotent Supabase SQL migration, RLS policies, private bucket creation, and environment template
- `src/store.tsx`, `src/localApi.ts`, `src/ui.tsx`, `src/face.ts`, `src/camera.tsx`, `src/qr.ts`, `src/BadgeModal.tsx`, `src/FaceEnrollModal.tsx` — Shared UI components and IndexedDB fallback
- `src/App.tsx` & `src/Onboarding.tsx` — Unified launch portal (`ARC-CORE` option + `ARC-VISION` option + single Admin sign-in) and setup wizard
- `src/CeoShell.tsx` — Executive shell with live `All | CORE | VISION` switcher, Command Center, Unified Approvals, and Settings
- `src/core/` — `CoreClockFlow.tsx`, `CoreCeoViews.tsx`, `CoreReports.tsx`, `WorkerApp.tsx`
- `src/vision/` — `VisionClockFlow.tsx`, `VisionPeople.tsx`, `VisionCeoViews.tsx`, `VisionPayroll.tsx`, `SupervisorApp.tsx`
