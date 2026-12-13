import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.PUBLIC_SUPABASE_URL as string | undefined;
const key = import.meta.env.PUBLIC_SUPABASE_ANON_KEY as string | undefined;

export const supabaseReady = Boolean(url && key);

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient | null {
  if (!supabaseReady) return null;
  if (!client) client = createClient(url!, key!, { auth: { persistSession: true, detectSessionInUrl: true } });
  return client;
}

export type Role = 'user' | 'rep' | 'admin';
export interface Profile {
  id: string;
  username: string;
  display_name: string | null;
  role: Role;
  ref_code: string | null;
}

export async function currentProfile(): Promise<Profile | null> {
  const c = sb();
  if (!c) return null;
  const { data: { session } } = await c.auth.getSession();
  if (!session) return null;
  const { data } = await c.from('profiles').select('id, username, display_name, role, ref_code').eq('id', session.user.id).maybeSingle();
  return (data as Profile) ?? null;
}
