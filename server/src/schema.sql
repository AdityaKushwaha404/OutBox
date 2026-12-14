CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), google_sub text UNIQUE NOT NULL,
  email text NOT NULL, name text NOT NULL, avatar text,
  slack_hook text, slack_channel text, slack_team text, slack_install uuid
);
CREATE TABLE IF NOT EXISTS sessions (
  sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expire ON sessions(expire);
CREATE TABLE IF NOT EXISTS senders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
  email text NOT NULL UNIQUE, password_cipher text
);
-- Hosted senders share the sandbox login supplied by the deployment.
ALTER TABLE senders ALTER COLUMN password_cipher DROP NOT NULL;
CREATE TABLE IF NOT EXISTS batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users,
  request_key uuid NOT NULL, fingerprint text NOT NULL, size integer NOT NULL,
  UNIQUE(user_id,request_key)
);
CREATE TABLE IF NOT EXISTS emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), batch_id uuid NOT NULL REFERENCES batches,
  user_id uuid NOT NULL REFERENCES users, sender_id uuid NOT NULL REFERENCES senders,
  recipient text NOT NULL, subject text NOT NULL, body text NOT NULL,
  scheduled_at timestamptz NOT NULL, due_at timestamptz NOT NULL,
  delay_seconds integer NOT NULL, hourly_limit integer NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','sending','sent','failed')),
  claimed_at timestamptz, finished_at timestamptz, preview_url text, detail text,
  version integer NOT NULL DEFAULT 1, UNIQUE(batch_id,recipient)
);
CREATE INDEX IF NOT EXISTS emails_schedule ON emails(user_id,due_at,id) WHERE status IN ('scheduled','sending');
CREATE INDEX IF NOT EXISTS emails_history ON emails(user_id,finished_at DESC,id) WHERE status IN ('sent','failed');
CREATE INDEX IF NOT EXISTS emails_pending_batch ON emails(batch_id,scheduled_at) WHERE status='scheduled';
ALTER TABLE emails ADD COLUMN IF NOT EXISTS search_indexed_version integer NOT NULL DEFAULT 0;
-- Existing jobs use the email ID. A changed schedule gets a fresh BullMQ job.
ALTER TABLE emails ADD COLUMN IF NOT EXISTS delivery_job_id uuid;
CREATE INDEX IF NOT EXISTS emails_pending_search ON emails(id) WHERE search_indexed_version <> version;
DROP INDEX IF EXISTS emails_search;
CREATE TABLE IF NOT EXISTS search_index_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  index_uuid text NOT NULL
);
CREATE TABLE IF NOT EXISTS sender_windows (
  user_id uuid NOT NULL REFERENCES users, sender_id uuid NOT NULL REFERENCES senders,
  hour_start timestamptz, used integer NOT NULL DEFAULT 0, cap integer NOT NULL,
  next_send timestamptz, last_send timestamptz, PRIMARY KEY(user_id,sender_id)
);
CREATE TABLE IF NOT EXISTS alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users,
  sender_id uuid NOT NULL REFERENCES senders, hour_start timestamptz NOT NULL,
  cap integer NOT NULL, install uuid NOT NULL, UNIQUE(user_id,sender_id,hour_start)
);
CREATE TABLE IF NOT EXISTS tasks (
  kind text NOT NULL, ref uuid NOT NULL, revision bigint NOT NULL DEFAULT 1,
  available_at timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY(kind,ref)
);
CREATE INDEX IF NOT EXISTS tasks_available ON tasks(available_at);
DELETE FROM tasks WHERE kind='index';
