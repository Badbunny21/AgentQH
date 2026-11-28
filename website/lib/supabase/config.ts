export interface SupabasePublicEnv {
  url: string;
  anonKey: string;
}

/** Public project URL and anon key only. Never a service-role key. */
export function supabaseEnv(): SupabasePublicEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!url.startsWith('https://') || url.includes('your-project') || url.includes('placeholder')) return null;
  if (anonKey.length < 20 || anonKey.includes('your-anon-key')) return null;
  return { url, anonKey };
}
