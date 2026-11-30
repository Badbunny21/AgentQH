export interface SupabasePublicEnv {
  url: string;
  anonKey: string;
}

const PRODUCTION_PROJECT_REF = 'bucmsetslcfmgbqwvilb';

/** Public project URL and anon key only. Never a service-role key or the mobile production project. */
export function supabaseEnv(): SupabasePublicEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!url.startsWith('https://') || url.includes('your-project') || url.includes('placeholder')) return null;
  if (url.includes(PRODUCTION_PROJECT_REF)) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) return null;
  if (parsed.pathname !== '/' && parsed.pathname !== '') return null;
  if (anonKey.length < 20 || anonKey.includes('your-anon-key') || anonKey.startsWith('sb_secret_')) return null;
  return { url: parsed.origin, anonKey };
}
