-- T Salon TokenRank — Supabase Postgres Schema & Atomic RPCs
-- All tables enable RLS with zero anon/authenticated policies so only
-- server-side `service_role` requests from Vercel can read/write data.

-- 1. User profiles & upload tokens
CREATE TABLE IF NOT EXISTS public.tr_users (
  user_id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Anonymous Developer',
  login TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '/icon-512x512.png',
  upload_token TEXT UNIQUE,
  tokens JSONB NOT NULL DEFAULT '{}'::jsonb,
  metrics_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  metrics_norm DOUBLE PRECISION NOT NULL DEFAULT 0,
  metrics_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tr_users_total ON public.tr_users (metrics_total DESC);
CREATE INDEX IF NOT EXISTS idx_tr_users_norm ON public.tr_users (metrics_norm DESC);
CREATE INDEX IF NOT EXISTS idx_tr_users_cost ON public.tr_users (metrics_cost DESC);
CREATE INDEX IF NOT EXISTS idx_tr_users_name_lower ON public.tr_users (LOWER(name));

-- 2. Per-device non-Codex / legacy tool totals & high-water marks
CREATE TABLE IF NOT EXISTS public.tr_devices (
  user_id TEXT NOT NULL REFERENCES public.tr_users(user_id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  tokens JSONB NOT NULL DEFAULT '{}'::jsonb,
  watermarks JSONB NOT NULL DEFAULT '{}'::jsonb,
  codex_ledger_version INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, device_id)
);

-- 3. Canonical v5 Codex turns (row-level, history-preserving upsert)
CREATE TABLE IF NOT EXISTS public.tr_codex_turns (
  user_id TEXT NOT NULL REFERENCES public.tr_users(user_id) ON DELETE CASCADE,
  turn_key TEXT NOT NULL,
  session_key TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT 'unknown',
  source_kind TEXT NOT NULL DEFAULT 'jsonl',
  input_total BIGINT NOT NULL DEFAULT 0,
  net_new_input BIGINT NOT NULL DEFAULT 0,
  output_tokens BIGINT NOT NULL DEFAULT 0,
  cache_read BIGINT NOT NULL DEFAULT 0,
  cache_write BIGINT NOT NULL DEFAULT 0,
  total_tokens BIGINT NOT NULL DEFAULT 0,
  norm_tokens BIGINT NOT NULL DEFAULT 0,
  pricing_tiers JSONB NOT NULL DEFAULT '{}'::jsonb,
  daily JSONB NOT NULL DEFAULT '{}'::jsonb,
  device_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, turn_key)
);

CREATE INDEX IF NOT EXISTS idx_tr_codex_turns_user_session
  ON public.tr_codex_turns (user_id, session_key);

-- 4. Daily timeseries events (powers all period leaderboards & personal pages)
CREATE TABLE IF NOT EXISTS public.tr_daily_events (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.tr_users(user_id) ON DELETE CASCADE,
  day DATE NOT NULL,
  device_id TEXT NOT NULL DEFAULT '',
  tool TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT 'unknown',
  source TEXT NOT NULL DEFAULT '',
  event_ts BIGINT NOT NULL,
  tokens BIGINT NOT NULL DEFAULT 0,
  raw_tokens BIGINT NOT NULL DEFAULT 0,
  norm_tokens BIGINT NOT NULL DEFAULT 0,
  in_tokens BIGINT NOT NULL DEFAULT 0,
  out_tokens BIGINT NOT NULL DEFAULT 0,
  cache_read_tokens BIGINT NOT NULL DEFAULT 0,
  cache_write_tokens BIGINT NOT NULL DEFAULT 0,
  cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  pricing_estimated BOOLEAN NOT NULL DEFAULT FALSE,
  pricing_snapshot_date TEXT NOT NULL DEFAULT '',
  day_signature TEXT
);

CREATE INDEX IF NOT EXISTS idx_tr_daily_events_day_user
  ON public.tr_daily_events (day DESC, user_id);
CREATE INDEX IF NOT EXISTS idx_tr_daily_events_user_day
  ON public.tr_daily_events (user_id, day DESC);
CREATE INDEX IF NOT EXISTS idx_tr_daily_events_user_source
  ON public.tr_daily_events (user_id, source);
CREATE INDEX IF NOT EXISTS idx_tr_daily_events_replace
  ON public.tr_daily_events (user_id, day, device_id, tool);

-- 5. Official Codex account audit snapshots
CREATE TABLE IF NOT EXISTS public.tr_codex_audits (
  user_id TEXT NOT NULL REFERENCES public.tr_users(user_id) ON DELETE CASCADE,
  account_audit_key TEXT NOT NULL,
  lifetime_tokens BIGINT NOT NULL DEFAULT 0,
  daily_buckets JSONB NOT NULL DEFAULT '[]'::jsonb,
  observed_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, account_audit_key)
);

-- 6. Per-device daily upload quota & in-flight lease
CREATE TABLE IF NOT EXISTS public.tr_upload_quota (
  user_id TEXT NOT NULL,
  device_hash TEXT NOT NULL,
  beijing_day DATE NOT NULL,
  success_count INT NOT NULL DEFAULT 0,
  lock_owner TEXT,
  lock_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, device_hash, beijing_day)
);

-- 7. Chunked upload staging & idempotent receipts
CREATE TABLE IF NOT EXISTS public.tr_upload_parts (
  user_id TEXT NOT NULL,
  device_hash TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  part_index INT NOT NULL,
  part_count INT NOT NULL,
  payload_b64 TEXT NOT NULL,
  bytes INT NOT NULL DEFAULT 0,
  record_count INT NOT NULL DEFAULT 0,
  owner TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, device_hash, batch_id, part_index)
);

CREATE TABLE IF NOT EXISTS public.tr_upload_receipts (
  user_id TEXT NOT NULL,
  device_hash TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  receipt JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, device_hash, batch_id)
);

-- Lock down Row Level Security on every table (service_role bypasses RLS; anon/authenticated blocked)
ALTER TABLE public.tr_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tr_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tr_codex_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tr_daily_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tr_codex_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tr_upload_quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tr_upload_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tr_upload_receipts ENABLE ROW LEVEL SECURITY;

-- Revoke direct access from anon/authenticated roles as defense-in-depth
REVOKE ALL ON TABLE
  public.tr_users,
  public.tr_devices,
  public.tr_codex_turns,
  public.tr_daily_events,
  public.tr_codex_audits,
  public.tr_upload_quota,
  public.tr_upload_parts,
  public.tr_upload_receipts
FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Atomic RPCs (service_role only)
-- ---------------------------------------------------------------------------

-- Atomic claim of daily upload window + in-flight lease
CREATE OR REPLACE FUNCTION public.tr_claim_upload_window(
  p_user_id TEXT,
  p_device_hash TEXT,
  p_day DATE,
  p_owner TEXT,
  p_in_flight_sec INT,
  p_daily_limit INT,
  p_day_ttl_sec INT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.tr_upload_quota%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_retry INT;
BEGIN
  INSERT INTO public.tr_upload_quota (user_id, device_hash, beijing_day, success_count)
  VALUES (p_user_id, p_device_hash, p_day, 0)
  ON CONFLICT (user_id, device_hash, beijing_day) DO NOTHING;

  SELECT * INTO v_row
  FROM public.tr_upload_quota
  WHERE user_id = p_user_id AND device_hash = p_device_hash AND beijing_day = p_day
  FOR UPDATE;

  IF v_row.lock_owner IS NOT NULL AND v_row.lock_expires_at IS NOT NULL AND v_row.lock_expires_at > v_now THEN
    v_retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.lock_expires_at - v_now)))::INT);
    RETURN jsonb_build_object('claimed', FALSE, 'reason', 'upload_in_flight', 'retry_after_seconds', v_retry);
  END IF;

  IF v_row.success_count >= p_daily_limit THEN
    RETURN jsonb_build_object('claimed', FALSE, 'reason', 'daily_upload_limit', 'retry_after_seconds', GREATEST(1, p_day_ttl_sec));
  END IF;

  UPDATE public.tr_upload_quota
  SET lock_owner = p_owner,
      lock_expires_at = v_now + make_interval(secs => p_in_flight_sec),
      updated_at = v_now
  WHERE user_id = p_user_id AND device_hash = p_device_hash AND beijing_day = p_day;

  RETURN jsonb_build_object('claimed', TRUE, 'reason', NULL, 'retry_after_seconds', 0);
END;
$$;

-- Atomic completion: verify lease owner, charge daily count, store optional receipt, clear lock
CREATE OR REPLACE FUNCTION public.tr_complete_upload_window(
  p_user_id TEXT,
  p_device_hash TEXT,
  p_day DATE,
  p_owner TEXT,
  p_batch_id TEXT DEFAULT NULL,
  p_receipt JSONB DEFAULT NULL
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_updated INT;
BEGIN
  UPDATE public.tr_upload_quota
  SET success_count = success_count + 1,
      lock_owner = NULL,
      lock_expires_at = NULL,
      updated_at = v_now
  WHERE user_id = p_user_id
    AND device_hash = p_device_hash
    AND beijing_day = p_day
    AND lock_owner = p_owner;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    -- Also allow completing across Beijing midnight when lease was claimed on previous day
    UPDATE public.tr_upload_quota
    SET lock_owner = NULL, lock_expires_at = NULL, updated_at = v_now
    WHERE user_id = p_user_id AND device_hash = p_device_hash AND lock_owner = p_owner;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated = 0 THEN
      RETURN FALSE;
    END IF;
    INSERT INTO public.tr_upload_quota (user_id, device_hash, beijing_day, success_count, updated_at)
    VALUES (p_user_id, p_device_hash, p_day, 1, v_now)
    ON CONFLICT (user_id, device_hash, beijing_day)
    DO UPDATE SET success_count = public.tr_upload_quota.success_count + 1, updated_at = v_now;
  END IF;

  IF p_batch_id IS NOT NULL AND p_receipt IS NOT NULL THEN
    INSERT INTO public.tr_upload_receipts (user_id, device_hash, batch_id, receipt, expires_at)
    VALUES (p_user_id, p_device_hash, p_batch_id, p_receipt, v_now + INTERVAL '24 hours')
    ON CONFLICT (user_id, device_hash, batch_id)
    DO UPDATE SET receipt = EXCLUDED.receipt, expires_at = EXCLUDED.expires_at;

    DELETE FROM public.tr_upload_parts
    WHERE user_id = p_user_id AND device_hash = p_device_hash AND batch_id = p_batch_id;
  END IF;

  RETURN TRUE;
END;
$$;

-- Compare-owner release on failure
CREATE OR REPLACE FUNCTION public.tr_release_upload_window(
  p_user_id TEXT,
  p_device_hash TEXT,
  p_owner TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.tr_upload_quota
  SET lock_owner = NULL, lock_expires_at = NULL, updated_at = NOW()
  WHERE user_id = p_user_id AND device_hash = p_device_hash AND lock_owner = p_owner;
END;
$$;

-- Atomic replacement of canonical Codex daily events for one user
CREATE OR REPLACE FUNCTION public.tr_replace_codex_daily_events(
  p_user_id TEXT,
  p_events JSONB
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.tr_daily_events
  WHERE user_id = p_user_id AND source = 'codex-ledger-v5';

  IF p_events IS NOT NULL AND jsonb_typeof(p_events) = 'array' AND jsonb_array_length(p_events) > 0 THEN
    INSERT INTO public.tr_daily_events (
      user_id, day, device_id, tool, model, source, event_ts,
      tokens, raw_tokens, norm_tokens, in_tokens, out_tokens,
      cache_read_tokens, cache_write_tokens, cost_usd,
      pricing_estimated, pricing_snapshot_date, day_signature
    )
    SELECT
      p_user_id,
      (e->>'day')::DATE,
      COALESCE(e->>'device_id', 'codex-ledger-v5'),
      COALESCE(e->>'tool', 'codex'),
      COALESCE(e->>'model', 'unknown'),
      'codex-ledger-v5',
      COALESCE((e->>'event_ts')::BIGINT, 0),
      COALESCE((e->>'tokens')::BIGINT, 0),
      COALESCE((e->>'raw_tokens')::BIGINT, 0),
      COALESCE((e->>'norm_tokens')::BIGINT, 0),
      COALESCE((e->>'in_tokens')::BIGINT, 0),
      COALESCE((e->>'out_tokens')::BIGINT, 0),
      COALESCE((e->>'cache_read_tokens')::BIGINT, 0),
      COALESCE((e->>'cache_write_tokens')::BIGINT, 0),
      COALESCE((e->>'cost_usd')::DOUBLE PRECISION, 0),
      COALESCE((e->>'pricing_estimated')::BOOLEAN, FALSE),
      COALESCE(e->>'pricing_snapshot_date', ''),
      e->>'day_signature'
    FROM jsonb_array_elements(p_events) AS e;
  END IF;
END;
$$;

-- Atomic per-(user, device, day, tools) upsert for non-Codex / legacy daily history
CREATE OR REPLACE FUNCTION public.tr_replace_device_day_events(
  p_user_id TEXT,
  p_device_id TEXT,
  p_day DATE,
  p_tools TEXT[],
  p_events JSONB
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.tr_daily_events
  WHERE user_id = p_user_id
    AND device_id = p_device_id
    AND day = p_day
    AND tool = ANY(p_tools);

  IF p_events IS NOT NULL AND jsonb_typeof(p_events) = 'array' AND jsonb_array_length(p_events) > 0 THEN
    INSERT INTO public.tr_daily_events (
      user_id, day, device_id, tool, model, source, event_ts,
      tokens, raw_tokens, norm_tokens, in_tokens, out_tokens,
      cache_read_tokens, cache_write_tokens, cost_usd,
      pricing_estimated, pricing_snapshot_date, day_signature
    )
    SELECT
      p_user_id,
      p_day,
      p_device_id,
      e->>'tool',
      COALESCE(e->>'model', 'unknown'),
      COALESCE(e->>'source', 'agent-history-v2'),
      COALESCE((e->>'event_ts')::BIGINT, 0),
      COALESCE((e->>'tokens')::BIGINT, 0),
      COALESCE((e->>'raw_tokens')::BIGINT, 0),
      COALESCE((e->>'norm_tokens')::BIGINT, 0),
      COALESCE((e->>'in_tokens')::BIGINT, 0),
      COALESCE((e->>'out_tokens')::BIGINT, 0),
      COALESCE((e->>'cache_read_tokens')::BIGINT, 0),
      COALESCE((e->>'cache_write_tokens')::BIGINT, 0),
      COALESCE((e->>'cost_usd')::DOUBLE PRECISION, 0),
      COALESCE((e->>'pricing_estimated')::BOOLEAN, FALSE),
      COALESCE(e->>'pricing_snapshot_date', ''),
      e->>'day_signature'
    FROM jsonb_array_elements(p_events) AS e;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION
  public.tr_claim_upload_window(TEXT, TEXT, DATE, TEXT, INT, INT, INT),
  public.tr_complete_upload_window(TEXT, TEXT, DATE, TEXT, TEXT, JSONB),
  public.tr_release_upload_window(TEXT, TEXT, TEXT),
  public.tr_replace_codex_daily_events(TEXT, JSONB),
  public.tr_replace_device_day_events(TEXT, TEXT, DATE, TEXT[], JSONB)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.tr_claim_upload_window(TEXT, TEXT, DATE, TEXT, INT, INT, INT),
  public.tr_complete_upload_window(TEXT, TEXT, DATE, TEXT, TEXT, JSONB),
  public.tr_release_upload_window(TEXT, TEXT, TEXT),
  public.tr_replace_codex_daily_events(TEXT, JSONB),
  public.tr_replace_device_day_events(TEXT, TEXT, DATE, TEXT[], JSONB)
TO service_role;
