// Derleme anında yayındaki ürünler (statik ürün sayfaları ve site haritası için)
import type { Product } from './types';
export async function buildTimeProducts(): Promise<Product[]> {
  const url = import.meta.env.PUBLIC_SUPABASE_URL; const key = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  try {
    const r = await fetch(`${url}/rest/v1/products?select=*&published=eq.true&order=sort`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}
