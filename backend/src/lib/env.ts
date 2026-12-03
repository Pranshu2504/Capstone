import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const env = {
  databaseUrl: required('DATABASE_URL'),
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  // Render sets no CORS_ORIGIN by default; keep localhost usable out of the box.
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  // The single demo user the API serves for unauthenticated requests.
  demoUserHandle: process.env.DEMO_USER_HANDLE ?? '@aria.chen',
  // Optional: without these, /api/auth/* returns 503 and every request falls
  // back to the demo user, same as before Supabase auth existed.
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  // Private Storage bucket holding user garment photos. Created on demand.
  wardrobeBucket: process.env.SUPABASE_WARDROBE_BUCKET ?? 'wardrobe',

  // ── Stylist (Claude) ────────────────────────────────────────────────────
  // Optional: without a key, garment uploads still work (they just skip the
  // vision pass) and /api/recommend falls back to deterministic scoring.
  // The model is fixed in lib/claude.ts.
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,

  // ── Voice (Sarvam) ──────────────────────────────────────────────────────
  // Optional: without a key the voice agent takes typed commands only.
  sarvamApiKey: process.env.SARVAM_API_KEY,
  /** Only for tests that point the SDK somewhere else. */
  sarvamBaseUrl: process.env.SARVAM_BASE_URL,
};
