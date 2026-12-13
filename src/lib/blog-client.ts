import { shareBtn } from './share';
// Blog yazısının altı: okunma sayacı, yazıdaki ürünler, paylaş düğmesi
import { sb } from './supabase';
import { esc, pageLang, t } from './lang';
import { fetchProducts } from './products';
import { productCard } from './render';

export async function blogExtras(p: { slug: string; product_slugs?: string[] }) {
  const L = pageLang();
  const k = 'ks_bv_' + p.slug;
  if (!sessionStorage.getItem(k)) { sessionStorage.setItem(k, '1'); sb()?.rpc('blog_view', { s: p.slug }).then(() => {}); }
  const box = document.getElementById('prods')!;
  const share = `<div class="blog-share2">${shareBtn(location.href, document.title, 'btn btn-sm', t('blog.share'))}</div>`;
  let prods = '';
  if (p.product_slugs?.length) {
    const { products } = await fetchProducts();
    const ps = products.filter((x) => p.product_slugs!.includes(x.slug));
    if (ps.length) prods = `<h2>${esc(t('blog.products'))}</h2><div class="grid">${ps.map((x) => productCard(x, L)).join('')}</div>`;
  }
  box.innerHTML = share + prods;

}
