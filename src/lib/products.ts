import { sb } from './supabase';
import { demoProducts } from './demo-products';
import type { Product } from './types';

export interface ProductResult { products: Product[]; demo: boolean }

export async function fetchProducts(): Promise<ProductResult> {
  const c = sb();
  if (!c) return { products: demoProducts, demo: true };
  const { data, error } = await c.from('products').select('*').eq('published', true).order('sort').order('created_at', { ascending: false });
  if (error) { console.error(error); return { products: [], demo: false }; }
  return { products: (data ?? []) as Product[], demo: false };
}

export async function fetchProduct(slug: string): Promise<{ product: Product | null; demo: boolean }> {
  const c = sb();
  if (!c) return { product: demoProducts.find((p) => p.slug === slug) ?? null, demo: true };
  const { data } = await c.from('products').select('*').eq('slug', slug).eq('published', true).maybeSingle();
  return { product: (data as Product) ?? null, demo: false };
}

export function formatPrice(p: Product, lang: string, freeLabel: string): string {
  if (!p.price) return freeLabel;
  try {
    return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : lang, { style: 'currency', currency: p.currency || 'TRY', maximumFractionDigits: 2 }).format(p.price);
  } catch { return `${p.price} ${p.currency}`; }
}
