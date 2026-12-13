export type Category = 'desktop' | 'mobile' | 'game' | 'web' | 'other';
export const categories: Category[] = ['desktop', 'mobile', 'game', 'web', 'other'];
export type Localized = Record<string, string>;

export interface Product {
  id: string;
  slug: string;
  category: Category;
  title: Localized;
  short: Localized;
  description: Localized;
  price: number;
  currency: string;
  gumroad_url: string;
  cover_url: string | null;
  screenshots: string[];
  video_url: string | null;
  demo_url: string | null;
  play_url: string | null;
  platforms: string[];
  featured: boolean;
  gold_included: boolean;
  published: boolean;
  sort: number;
  created_at: string;
}

export function loc(v: Localized | null | undefined, lang: string): string {
  if (!v) return '';
  return v[lang] || v.tr || v.en || Object.values(v)[0] || '';
}
