-- Supabase exposes every table in `public` through its REST API, reachable with
-- the publishable key shipped in the app. Row Level Security with no policies
-- shuts that door; the backend connects as the table owner and is unaffected.
-- Enabling it again on a table that already has it is a no-op.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
