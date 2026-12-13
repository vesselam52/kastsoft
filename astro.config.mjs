// @ts-check
import { defineConfig } from 'astro/config';

// GitHub Pages: depo adı "kastsoft" ise BASE_PATH=/kastsoft olur.
// Kendi alan adı (ör. kastsoft.app) bağlanınca BASE_PATH=/ yapılır.
const base = process.env.BASE_PATH || '/';
const site = process.env.SITE_URL || 'https://vesselam52.github.io';

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  build: { format: 'directory' },
});
