-- ARC-TRACK · Supabase PostgreSQL & Storage Schema
-- Optional manual setup script (the server also auto-runs migrations on startup).
-- Safe and idempotent to execute inside Supabase SQL Editor.

-- 1. Core + Vision Shared Tables (14 at_* tables)
CREATE TABLE IF NOT EXISTS at_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  initialized BOOLEAN NOT NULL DEFAULT FALSE,
  revision BIGINT NOT NULL DEFAULT 0,
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ceo_json JSONB,
  ceo_pin_hash TEXT NOT NULL DEFAULT '',
  ceo_salt TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO at_settings (id, initialized)
VALUES (1, FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS at_core_workers (
  id TEXT PRIMARY KEY,
  employee_no TEXT NOT NULL,
  role TEXT NOT NULL,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_at_core_workers_emp ON at_core_workers(employee_no);

CREATE TABLE IF NOT EXISTS at_core_attendance (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  date TEXT NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_at_core_att_worker_date ON at_core_attendance(worker_id, date);

CREATE TABLE IF NOT EXISTS at_core_journals (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  date TEXT NOT NULL,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS at_core_requests (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS at_vision_people (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  employee_no TEXT NOT NULL,
  supervisor_id TEXT,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_at_vision_people_kind ON at_vision_people(kind);
CREATE INDEX IF NOT EXISTS idx_at_vision_people_sup ON at_vision_people(supervisor_id);

CREATE TABLE IF NOT EXISTS at_vision_attendance (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  date TEXT NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_at_vision_att_worker_date ON at_vision_attendance(worker_id, date);

CREATE TABLE IF NOT EXISTS at_vision_overtime (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS at_vision_finance (
  id TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS at_vision_notes (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_at_vision_notes_created ON at_vision_notes(created_at DESC);

CREATE TABLE IF NOT EXISTS at_vision_checkins (
  id TEXT PRIMARY KEY,
  supervisor_id TEXT NOT NULL,
  date TEXT NOT NULL,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS at_vision_releases (
  id TEXT PRIMARY KEY,
  week_end TEXT NOT NULL,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS at_vision_bom (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_at_vision_bom_site ON at_vision_bom(site_id);

CREATE TABLE IF NOT EXISTS at_vision_receipts (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_at_vision_receipts_site ON at_vision_receipts(site_id);
CREATE INDEX IF NOT EXISTS idx_at_vision_receipts_site_date ON at_vision_receipts(site_id, date DESC);

CREATE TABLE IF NOT EXISTS at_sessions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  person_id TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_at_sessions_expires_at ON at_sessions(expires_at);

CREATE TABLE IF NOT EXISTS at_photos (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE at_photos ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_at_photos_expires_at ON at_photos(expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_at_core_requests_status ON at_core_requests(status);
CREATE INDEX IF NOT EXISTS idx_at_vision_overtime_status ON at_vision_overtime(status);
CREATE INDEX IF NOT EXISTS idx_at_vision_finance_status ON at_vision_finance(status);
CREATE INDEX IF NOT EXISTS idx_at_vision_checkins_sup_date ON at_vision_checkins(supervisor_id, date);

-- 2. Lock down PostgREST access (backend connects via privileged postgres role)
ALTER TABLE at_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_core_workers ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_core_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_core_journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_core_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_overtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_finance ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_bom ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_vision_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE at_photos ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE
      at_settings, at_core_workers, at_core_attendance, at_core_journals, at_core_requests,
      at_vision_people, at_vision_attendance, at_vision_overtime, at_vision_finance,
      at_vision_notes, at_vision_checkins, at_vision_releases, at_vision_bom, at_vision_receipts,
      at_sessions, at_photos
    FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE
      at_settings, at_core_workers, at_core_attendance, at_core_journals, at_core_requests,
      at_vision_people, at_vision_attendance, at_vision_overtime, at_vision_finance,
      at_vision_notes, at_vision_checkins, at_vision_releases, at_vision_bom, at_vision_receipts,
      at_sessions, at_photos
    FROM authenticated;
  END IF;
END $$;

-- 3. Private Storage Bucket for Verification & Audit Photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'arc-track-photos',
  'arc-track-photos',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;
