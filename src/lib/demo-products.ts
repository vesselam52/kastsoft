import type { Product } from './types';

// Veritabanı bağlanana kadar gösterilen örnek ürünler.
const base = { screenshots: [], video_url: null, demo_url: null, play_url: null, cover_url: null, published: true, gumroad_url: 'https://gumroad.com/' };

export const demoProducts: Product[] = [
  { ...base, id: 'd1', slug: 'gece-kosucusu', category: 'game', price: 49, currency: 'TRY', featured: true, gold_included: true, sort: 1, created_at: '2026-12-01',
    platforms: ['Windows', 'Web'], play_url: '#',
    title: { tr: 'Gece Koşucusu', en: 'Night Runner' },
    short: { tr: 'Neon şehirde hızlı tempolu sonsuz koşu oyunu.', en: 'A fast paced endless runner in a neon city.' },
    description: { tr: 'Engellerden kaç, puan topla, arkadaşlarınla skor tablosunda yarış. (Örnek ürün)', en: 'Dodge obstacles, collect points and race your friends on the leaderboard. (Sample product)' } },
  { ...base, id: 'd2', slug: 'not-defteri-pro', category: 'desktop', price: 99, currency: 'TRY', featured: true, gold_included: false, sort: 2, created_at: '2026-11-20',
    platforms: ['Windows', 'macOS'], demo_url: '#',
    title: { tr: 'Not Defteri Pro', en: 'Notebook Pro' },
    short: { tr: 'Hızlı, sade ve şifreli not uygulaması.', en: 'A fast, clean and encrypted notes app.' },
    description: { tr: 'Notlarını etiketle, ara, şifrele. İnternetsiz de çalışır. (Örnek ürün)', en: 'Tag, search and encrypt your notes. Works offline. (Sample product)' } },
  { ...base, id: 'd3', slug: 'butce-cebimde', category: 'mobile', price: 0, currency: 'TRY', featured: true, gold_included: false, sort: 3, created_at: '2026-11-10',
    platforms: ['Android', 'iOS'],
    title: { tr: 'Bütçe Cebimde', en: 'Pocket Budget' },
    short: { tr: 'Harcamalarını saniyeler içinde kaydet.', en: 'Track your spending in seconds.' },
    description: { tr: 'Aylık bütçe, grafikler ve hatırlatmalar. (Örnek ürün)', en: 'Monthly budgets, charts and reminders. (Sample product)' } },
  { ...base, id: 'd4', slug: 'vitrin-sablonu', category: 'web', price: 149, currency: 'TRY', featured: false, gold_included: true, sort: 4, created_at: '2026-10-28',
    platforms: ['Web'],
    title: { tr: 'Vitrin Web Şablonu', en: 'Showcase Web Template' },
    short: { tr: 'Küçük işletmeler için hazır web sitesi.', en: 'A ready made website for small businesses.' },
    description: { tr: 'Telefon uyumlu, hızlı ve kolay düzenlenen site şablonu. (Örnek ürün)', en: 'Mobile friendly, fast and easy to edit. (Sample product)' } },
  { ...base, id: 'd5', slug: 'kelime-avcisi', category: 'game', price: 29, currency: 'TRY', featured: false, gold_included: false, sort: 5, created_at: '2026-10-15',
    platforms: ['Android', 'Web'], play_url: '#',
    title: { tr: 'Kelime Avcısı', en: 'Word Hunter' },
    short: { tr: 'Arkadaşlarınla oynanan kelime bulmaca oyunu.', en: 'A word puzzle game to play with friends.' },
    description: { tr: 'Harfleri birleştir, kelimeleri bul, turnuvalara katıl. (Örnek ürün)', en: 'Connect letters, find words and join tournaments. (Sample product)' } },
];
