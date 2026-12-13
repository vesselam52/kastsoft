import type { APIRoute } from 'astro';
export const GET: APIRoute = ({ site }) => {
  const base = new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), site).href;
  return new Response(`User-agent: *\nAllow: /\nDisallow: ${new URL(base).pathname}tr/admin/\nDisallow: ${new URL(base).pathname}en/admin/\nSitemap: ${base}sitemap.xml\n`, { headers: { 'Content-Type': 'text/plain' } });
};
