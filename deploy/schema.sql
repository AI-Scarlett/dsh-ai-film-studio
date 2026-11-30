CREATE TABLE IF NOT EXISTS projects (
  project_id text PRIMARY KEY,
  name text NOT NULL,
  brief text NOT NULL DEFAULT '',
  status text NOT NULL,
  stage text NOT NULL,
  document jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS project_assets (
  asset_id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(project_id),
  kind text NOT NULL,
  path text NOT NULL,
  sha256 text NOT NULL,
  bytes bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS analysis_reports (
  report_id bigserial PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(project_id),
  document jsonb NOT NULL,
  imported_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS screenplays (
  screenplay_id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(project_id),
  version integer NOT NULL,
  status text NOT NULL,
  document jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS shots (
  shot_id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(project_id),
  status text NOT NULL,
  document jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS shot_renders (
  render_id text PRIMARY KEY,
  shot_id text NOT NULL REFERENCES shots(shot_id),
  version integer NOT NULL,
  status text NOT NULL,
  document jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
  review_id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(project_id),
  target_type text NOT NULL,
  target_id text NOT NULL,
  decision text NOT NULL,
  document jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS gpu_tasks (
  task_id text PRIMARY KEY,
  project_id text,
  engine text NOT NULL,
  status text NOT NULL,
  document jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS system_events (
  event_id bigserial PRIMARY KEY,
  project_id text,
  task_id text,
  kind text NOT NULL,
  document jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
