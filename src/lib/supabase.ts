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

// Misafir oyuncu: üye olmadan botlara karşı oyun için ayrı anonim oturum.
// Ayrı depolama anahtarı kullanır; sitenin geri kalanı bu oturumu hiç görmez.
let guest: SupabaseClient | null = null;
export function guestSb(): SupabaseClient | null {
  if (!supabaseReady) return null;
  if (!guest) guest = createClient(url!, key!, { auth: { persistSession: true, detectSessionInUrl: false, storageKey: 'ks-guest-auth' } });
  return guest;
}
/** Misafir oturumu yoksa açar (anonim giriş) */
export async function ensureGuest(): Promise<SupabaseClient> {
  const g = guestSb()!;
  const { data: { session } } = await g.auth.getSession();
  if (!session) { const { error } = await g.auth.signInAnonymously(); if (error) throw error; }
  return g;
}
let gameClient: SupabaseClient | null = null;
export function setGameClient(c: SupabaseClient) { gameClient = c; }
export function gameSb(): SupabaseClient | null { return gameClient ?? sb(); }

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
