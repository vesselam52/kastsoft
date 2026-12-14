// KastSoft yönetim paneli. Her bölüm bir "varlık" tanımıyla çalışır:
// tablo adı + alan listesi verilir, liste/arama/ekleme/düzenleme/silme otomatik olur.
import type { SupabaseClient } from '@supabase/supabase-js';
import { esc, href, safeUrl } from './lang';
import { loc } from './types';

// ─── Ortam ────────────────────────────────────────────────────────────────
const L = document.documentElement.lang;
const boot = JSON.parse(document.getElementById('adm-boot')!.textContent!);
const A: Record<string, string> = boot.adm;
const LANGS: string[] = boot.langs;
const DICTS: Record<string, Record<string, string>> = boot.dicts;
const a = (k: string) => A[k] ?? k;
const tl = (v: any) => loc(v, L);
let c: SupabaseClient;
let productOpts: [string, string][] = [];
let categoryOpts: [string, string][] = [];
let repOpts: [string, string][] = [];

const main = () => document.getElementById('adm-main')!;
export function toast(text: string, kind: 'ok' | 'err' = 'ok') {
  const el = document.getElementById('adm-toast')!;
  el.textContent = text; el.className = `toast ${kind}`;
  clearTimeout((el as any)._t); (el as any)._t = setTimeout(() => (el.className = 'toast hidden'), 3500);
}
const errMsg = (e: any) => (/relation .* does not exist|Could not find the table/i.test(e?.message || '') ? a('migrationMissing') : e?.message || String(e));
const fmtDate = (v: string | null) => (v ? new Date(v).toLocaleString(L, { dateStyle: 'medium', timeStyle: 'short' }) : '–');
const toLocalInput = (v: string | null) => {
  if (!v) return '';
  const d = new Date(v); const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const slugify = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

// ─── Alanlar ──────────────────────────────────────────────────────────────
type FT = 'date' | 'text' | 'url' | 'email' | 'number' | 'bool' | 'select' | 'i18n' | 'i18nArea' | 'lines' | 'csv' | 'datetime' | 'color' | 'slug' | 'textarea' | 'products' | 'readonly';
interface Field { k: string; type: FT; label?: string; options?: () => [string, string][]; from?: string; full?: boolean; nullable?: boolean; step?: string; required?: boolean; pattern?: string; show?: 'date'; def?: string }

function fieldHtml(f: Field, v: any): string {
  const label = esc(f.label ?? a('f.' + f.k));
  const n = `f_${f.k}`;
  const req = f.required ? ' required' : '';
  const pat = f.pattern ? ` pattern="${f.pattern}"` : '';
  switch (f.type) {
    case 'bool':
      return `<label class="check sw"><input type="checkbox" name="${n}" ${v ? 'checked' : ''}> <span>${label}</span></label>`;
    case 'select':
      return `<div class="field"><label>${label}</label><select name="${n}">${(f.options?.() ?? []).map(([val, txt]) => `<option value="${esc(val)}" ${String(v ?? '') === val ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select></div>`;
    case 'i18n': case 'i18nArea':
      return `<div class="field full"><label>${label}</label><div class="langs-grid">${LANGS.map((l) => f.type === 'i18n'
        ? `<div class="lf"><span class="lt">${l.toUpperCase()}</span><input type="text" name="${n}__${l}" value="${esc(v?.[l] || (f.def ? DICTS[l]?.[f.def] ?? '' : ''))}"${l === 'tr' ? req : ''}></div>`
        : `<div class="lf"><span class="lt">${l.toUpperCase()}</span><textarea name="${n}__${l}" rows="8">${esc(v?.[l] || (f.def ? DICTS[l]?.[f.def] ?? '' : ''))}</textarea></div>`).join('')}</div></div>`;
    case 'lines':
      return `<div class="field full"><label>${label}</label><textarea name="${n}" rows="4">${esc((v ?? []).join('\n'))}</textarea></div>`;
    case 'csv':
      return `<div class="field"><label>${label}</label><input type="text" name="${n}" value="${esc((v ?? []).join(', '))}"></div>`;
    case 'datetime':
      return `<div class="field"><label>${label}</label><input type="datetime-local" name="${n}" value="${toLocalInput(v)}"></div>`;
    case 'date':
      return `<div class="field"><label>${label}</label><input type="date" name="${n}" value="${esc(String(v ?? '').slice(0, 10))}"></div>`;
    case 'color':
      return `<div class="field"><label>${label}</label><input type="color" name="${n}" value="${esc(v || '#ff5b45')}"></div>`;
    case 'textarea':
      return `<div class="field full"><label>${label}</label><textarea name="${n}">${esc(v ?? '')}</textarea></div>`;
    case 'products':
      return `<div class="field full"><label>${label}</label><div class="pick">${productOpts.map(([s, txt]) =>
        `<label class="check"><input type="checkbox" name="${n}" value="${esc(s)}" ${(v ?? []).includes(s) ? 'checked' : ''}> ${esc(txt)}</label>`).join('') || `<span class="muted small">${a('empty')}</span>`}</div></div>`;
    case 'readonly':
      return `<div class="field"><label>${label}</label><div class="ro">${esc(f.show === 'date' ? fmtDate(v) : v ?? '–')}</div></div>`;
    case 'number':
      return `<div class="field"><label>${label}</label><input type="number" name="${n}" step="${f.step ?? 'any'}" value="${v ?? ''}"></div>`;
    default: {
      const type = f.type === 'slug' ? 'text' : f.type;
      const img = f.k.endsWith('cover_url') && safeUrl(v) ? `<img class="prev" src="${esc(v)}" alt="">` : '';
      return `<div class="field ${f.full ? 'full' : ''}"><label>${label}</label><input type="${type}" name="${n}" value="${esc(v ?? '')}"${req}${f.type === 'slug' ? ' pattern="[a-z0-9-]{2,80}"' : pat}>${img}</div>`;
    }
  }
}

function readField(form: HTMLFormElement, f: Field): any {
  const el = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
  const n = `f_${f.k}`;
  switch (f.type) {
    case 'bool': return !!el(n)?.checked;
    case 'i18n': case 'i18nArea': return Object.fromEntries(LANGS.map((l) => [l, (el(`${n}__${l}`)?.value ?? '').trim()]));
    case 'lines': return (el(n)?.value ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
    case 'csv': return (el(n)?.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    case 'datetime': { const v = el(n)?.value; return v ? new Date(v).toISOString() : null; }
    case 'number': { const v = el(n)?.value ?? ''; return v === '' ? (f.nullable ? null : 0) : Number(v); }
    case 'products': return [...form.querySelectorAll<HTMLInputElement>(`input[name="${n}"]:checked`)].map((i) => i.value);
    case 'readonly': return undefined;
    default: { const v = (el(n)?.value ?? '').trim(); return v === '' && f.nullable ? null : v; }
  }
}

// ─── Liste + form motoru ──────────────────────────────────────────────────
interface Entity {
  table: string; pk?: string; title: string; hint?: string;
  order?: [string, boolean][];
  fields: Field[];
  rowTitle: (r: any) => string; rowSub?: (r: any) => string; badges?: (r: any) => [string, string?][];
  load?: () => Promise<any[]>; filter?: (r: any) => boolean;
  noCreate?: boolean; noDelete?: boolean; defaults?: Record<string, any>;
  extra?: (r: any) => string; viewUrl?: (r: any) => string; csv?: string[];
  afterSave?: () => void;
  actions?: (form: HTMLFormElement, r: any, reload: () => void) => void;
}

async function crud(e: Entity) {
  const pk = e.pk ?? 'id';
  main().innerHTML = `<div class="sec-head"><h2>${esc(e.title)}</h2><div class="sec-act">
      <input type="search" class="adm-search" placeholder="${esc(a('search'))}">
      ${e.csv ? `<button class="btn btn-sm btn-ghost" data-csv>⬇ CSV</button>` : ''}
      ${e.noCreate ? '' : `<button class="btn btn-primary btn-sm" data-new>+ ${esc(a('new'))}</button>`}</div></div>
    ${e.hint ? `<p class="notice">${esc(e.hint)}</p>` : ''}
    <form class="card adm-form hidden"></form>
    <div class="card list"><p class="muted">${esc(a('loading'))}</p></div>`;
  const form = main().querySelector<HTMLFormElement>('.adm-form')!;
  const list = main().querySelector<HTMLElement>('.list')!;
  const search = main().querySelector<HTMLInputElement>('.adm-search')!;
  let rows: any[] = [];

  async function load() {
    try {
      if (e.load) rows = await e.load();
      else {
        let q = c.from(e.table).select('*');
        for (const [col, asc] of e.order ?? []) q = q.order(col, { ascending: asc });
        const { data, error } = await q;
        if (error) throw error;
        rows = data ?? [];
      }
      if (e.filter) rows = rows.filter(e.filter);
      draw();
    } catch (err) { list.innerHTML = `<p class="notice err">${esc(errMsg(err))}</p>`; }
  }
  function draw() {
    const qv = search.value.toLocaleLowerCase(L).trim();
    const shown = rows.filter((r) => !qv || JSON.stringify(r).toLocaleLowerCase(L).includes(qv));
    list.innerHTML = shown.length ? shown.map((r) => `<div class="row">
        <div class="r-main"><b>${esc(e.rowTitle(r) || '–')}</b>${e.rowSub ? `<span class="muted small">${esc(e.rowSub(r))}</span>` : ''}</div>
        <div class="r-badges">${(e.badges?.(r) ?? []).map(([txt, cls]) => `<span class="badge ${cls ?? ''}">${esc(txt)}</span>`).join('')}</div>
        <div class="r-act">
          ${e.viewUrl ? `<a class="btn btn-sm btn-ghost" target="_blank" href="${esc(e.viewUrl(r))}">↗</a>` : ''}
          <button class="btn btn-sm" data-edit="${esc(r[pk])}">${esc(a('edit'))}</button>
          ${e.noDelete ? '' : `<button class="btn btn-sm btn-ghost" data-del="${esc(r[pk])}">${esc(a('delete'))}</button>`}
        </div></div>`).join('') : `<p class="muted" style="margin:0">${esc(a('empty'))}</p>`;
  }
  function open(r?: any) {
    const v = r ?? { ...(e.defaults ?? {}) };
    form.dataset.id = r ? String(r[pk]) : '';
    form.innerHTML = `<div class="form-grid">${e.fields.map((f) => fieldHtml(f, v[f.k])).join('')}</div>
      ${r && e.extra ? e.extra(r) : ''}
      <div class="form-btns"><button class="btn btn-primary" type="submit">${esc(a('save'))}</button>
      <button class="btn btn-ghost" type="button" data-cancel>${esc(a('cancel'))}</button></div>`;
    form.classList.remove('hidden');
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (r && e.actions) e.actions(form, r, () => { form.classList.add('hidden'); load(); });
    // Addan otomatik adres
    const slugF = e.fields.find((f) => f.type === 'slug');
    if (slugF && !r) {
      const src = form.elements.namedItem(`f_${slugF.from ?? 'title'}__tr`) as HTMLInputElement | null;
      const dst = form.elements.namedItem(`f_${slugF.k}`) as HTMLInputElement;
      src?.addEventListener('input', () => { if (!dst.dataset.touched) dst.value = slugify(src.value); });
      dst.addEventListener('input', () => (dst.dataset.touched = '1'));
    }
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const row: Record<string, any> = {};
    for (const f of e.fields) { const v = readField(form, f); if (v !== undefined) row[f.k] = v; }
    const id = form.dataset.id;
    const btn = form.querySelector<HTMLButtonElement>('[type=submit]')!; btn.disabled = true;
    const { error } = id ? await c.from(e.table).update(row).eq(pk, id) : await c.from(e.table).insert(row);
    btn.disabled = false;
    if (error) return toast(errMsg(error), 'err');
    toast(a('saved')); form.classList.add('hidden'); e.afterSave?.(); load();
  });
  form.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest('[data-cancel]')) form.classList.add('hidden');
    const cp = t.closest<HTMLElement>('[data-copy]');
    if (cp) { navigator.clipboard.writeText(cp.dataset.copy!); toast(a('copied')); }
    const gold = t.closest<HTMLElement>('[data-gold]');
    if (gold) {
      const inp = form.elements.namedItem('f_gold_until') as HTMLInputElement;
      if (gold.dataset.gold === 'off') inp.value = '';
      else { const base = inp.value && new Date(inp.value) > new Date() ? new Date(inp.value) : new Date(); base.setDate(base.getDate() + 30); inp.value = toLocalInput(base.toISOString()); }
    }
  });
  list.addEventListener('click', async (ev) => {
    const t = ev.target as HTMLElement;
    const ed = t.closest<HTMLElement>('[data-edit]');
    if (ed) open(rows.find((r) => String(r[pk]) === ed.dataset.edit));
    const del = t.closest<HTMLElement>('[data-del]');
    if (del && confirm(a('confirmDelete'))) {
      const { error } = await c.from(e.table).delete().eq(pk, del.dataset.del!);
      if (error) return toast(errMsg(error), 'err');
      toast(a('deleted')); load();
    }
  });
  main().querySelector('[data-new]')?.addEventListener('click', () => open());
  main().querySelector('[data-csv]')?.addEventListener('click', () => downloadCsv(e.table, rows, e.csv!));
  search.addEventListener('input', draw);
  load();
}

// ─── CSV (Excel Türkçe karakterleri doğru açsın diye BOM + noktalı virgül) ──
export function downloadCsv(name: string, rows: any[], cols: string[]) {
  const cell = (v: any) => {
    const s = v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.join(', ') : tl(v) || JSON.stringify(v)) : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((k) => cell(r[k])).join(';'))].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = `kastsoft-${name}-${new Date().toISOString().slice(0, 10)}.csv`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ─── Bölüm tanımları ──────────────────────────────────────────────────────
const currencies = () => ['USD', 'TRY', 'EUR'].map((x) => [x, x] as [string, string]);
const yesNo = (v: boolean, on = 'published', off = 'draft'): [string, string?] => [a(v ? on : off), v ? 'badge-accent' : ''];

const entities: Record<string, () => Entity> = {
  products: () => ({
    table: 'products', title: a('nav.products'), order: [['sort', true], ['created_at', false]],
    rowTitle: (r) => tl(r.title), rowSub: (r) => `/${r.slug} · ${categoryOpts.find(([s]) => s === r.category)?.[1] ?? r.category} · ${r.price} ${r.currency}`,
    badges: (r) => [yesNo(r.published), ...(r.featured ? [['★ ' + a('f.featured'), 'badge-gold'] as [string, string]] : []),
      ...(r.visibility && r.visibility !== 'public' ? [['👁 ' + a('vis.' + r.visibility), 'badge-accent'] as [string, string]] : [])],
    viewUrl: (r) => href(`${L}/product/?u=${encodeURIComponent(r.slug)}`),
    defaults: { currency: 'USD', sort: 100, published: true, category: 'desktop' },
    csv: ['slug', 'title', 'category', 'price', 'currency', 'gumroad_url', 'published', 'featured', 'sort'],
    afterSave: loadOptions,
    fields: [
      { k: 'title', type: 'i18n', required: true }, { k: 'slug', type: 'slug', required: true },
      { k: 'category', type: 'select', options: () => categoryOpts }, { k: 'price', type: 'number', step: '0.01' },
      { k: 'currency', type: 'select', options: currencies }, { k: 'sort', type: 'number', step: '1' },
      { k: 'short', type: 'i18n' }, { k: 'description', type: 'i18nArea' },
      { k: 'gumroad_url', type: 'url', full: true }, { k: 'cover_url', type: 'url', nullable: true, full: true },
      { k: 'screenshots', type: 'lines' }, { k: 'video_url', type: 'url', nullable: true }, { k: 'demo_url', type: 'url', nullable: true },
      { k: 'play_url', type: 'url', nullable: true }, { k: 'platforms', type: 'csv' },
      { k: 'published', type: 'bool' }, { k: 'featured', type: 'bool' }, { k: 'visibility', type: 'select', options: [['public', a('vis.public')], ['reps', a('vis.reps')], ['admin', a('vis.admin')]] },
    ],
  }),
  categories: () => ({
    table: 'categories', pk: 'slug', title: a('nav.categories'), order: [['sort', true]],
    rowTitle: (r) => `${r.icon} ${tl(r.name)}`, rowSub: (r) => r.slug, badges: (r) => [yesNo(r.visible, 'on', 'off')],
    defaults: { icon: '🧩', sort: 100, visible: true }, afterSave: loadOptions,
    fields: [{ k: 'name', type: 'i18n', required: true }, { k: 'slug', type: 'slug', from: 'name', required: true },
      { k: 'icon', type: 'text' }, { k: 'sort', type: 'number', step: '1' }, { k: 'visible', type: 'bool' }],
  }),
  bundles: () => ({
    table: 'bundles', title: a('nav.bundles'), hint: a('hint.bundles'), order: [['sort', true]],
    rowTitle: (r) => tl(r.title), rowSub: (r) => `${(r.product_slugs ?? []).length} · ${r.price} ${r.currency}`, badges: (r) => [yesNo(r.published)],
    defaults: { currency: 'USD', sort: 100 }, csv: ['slug', 'title', 'product_slugs', 'price', 'currency', 'gumroad_url', 'published'],
    fields: [{ k: 'title', type: 'i18n', required: true }, { k: 'slug', type: 'slug', required: true },
      { k: 'price', type: 'number', step: '0.01' }, { k: 'old_price', type: 'number', step: '0.01', nullable: true },
      { k: 'currency', type: 'select', options: currencies }, { k: 'sort', type: 'number', step: '1' },
      { k: 'description', type: 'i18nArea' }, { k: 'product_slugs', type: 'products' },
      { k: 'gumroad_url', type: 'url', full: true }, { k: 'cover_url', type: 'url', nullable: true, full: true }, { k: 'published', type: 'bool' }],
  }),
  campaigns: () => ({
    table: 'campaigns', title: a('nav.campaigns'), order: [['sort', true], ['created_at', false]],
    rowTitle: (r) => `${r.badge ? r.badge + ' · ' : ''}${tl(r.title)}`,
    rowSub: (r) => `${fmtDate(r.starts_at)} → ${r.ends_at ? fmtDate(r.ends_at) : '∞'}`,
    badges: (r) => [r.active && (!r.ends_at || new Date(r.ends_at) > new Date()) ? [a('active'), 'badge-accent'] : [a('passive')]],
    defaults: { active: true, sort: 100, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 7 * 864e5).toISOString() },
    fields: [{ k: 'title', type: 'i18n', required: true }, { k: 'text', type: 'i18n' }, { k: 'badge', type: 'text', nullable: true },
      { k: 'link', type: 'url', nullable: true }, { k: 'starts_at', type: 'datetime' }, { k: 'ends_at', type: 'datetime' },
      { k: 'sort', type: 'number', step: '1' }, { k: 'product_slugs', type: 'products' }, { k: 'active', type: 'bool' }],
  }),
  coupons: () => ({
    table: 'coupons', title: a('nav.coupons'), hint: a('hint.coupons'), order: [['created_at', false]],
    rowTitle: (r) => r.code, rowSub: (r) => `${r.percent ? '%' + r.percent : ''} ${r.note ?? ''} · ${r.ends_at ? fmtDate(r.ends_at) : '∞'}`,
    badges: (r) => [yesNo(r.active, 'active', 'passive'), ...(r.show_on_site ? [[a('f.show_on_site')] as [string]] : [])],
    defaults: { active: true }, csv: ['code', 'percent', 'note', 'starts_at', 'ends_at', 'active'],
    fields: [{ k: 'code', type: 'text', required: true, pattern: '[A-Za-z0-9_\\-]{2,40}' }, { k: 'percent', type: 'number', step: '1', nullable: true },
      { k: 'note', type: 'text', nullable: true, full: true }, { k: 'starts_at', type: 'datetime' }, { k: 'ends_at', type: 'datetime' },
      { k: 'product_slugs', type: 'products' }, { k: 'active', type: 'bool' }, { k: 'show_on_site', type: 'bool' }],
  }),
  tokens: () => ({
    table: 'token_packages', title: a('nav.tokens'), hint: a('hint.tokens'), order: [['sort', true]],
    rowTitle: (r) => tl(r.name) || `${r.tokens}`, rowSub: (r) => `${r.tokens} + ${r.bonus} · ${r.price} ${r.currency}`, badges: (r) => [yesNo(r.active, 'active', 'passive')],
    defaults: { currency: 'USD', sort: 100, bonus: 0, active: true },
    fields: [{ k: 'name', type: 'i18n' }, { k: 'tokens', type: 'number', step: '1', label: a('f.tokens_n') }, { k: 'bonus', type: 'number', step: '1' },
      { k: 'price', type: 'number', step: '0.01' }, { k: 'currency', type: 'select', options: currencies }, { k: 'sort', type: 'number', step: '1' },
      { k: 'gumroad_url', type: 'url', full: true }, { k: 'active', type: 'bool' }],
  }),
  gifts: () => ({
    table: 'gifts', title: a('nav.gifts'), hint: a('hint.gifts'), order: [['sort', true]],
    rowTitle: (r) => `${r.emoji} ${tl(r.name) || r.slug}`, rowSub: (r) => `${r.price} 🪙 · ${a('gf.cat.' + r.category)}`, badges: (r) => [yesNo(r.active, 'active', 'passive')],
    defaults: { emoji: '🎁', price: 1, category: 'fun', sort: 200, active: true },
    fields: [{ k: 'emoji', type: 'text', required: true }, { k: 'name', type: 'i18n', required: true }, { k: 'slug', type: 'slug', from: 'name', required: true },
      { k: 'price', type: 'number', step: '0.05', label: a('f.gift_price') },
      { k: 'category', type: 'select', options: () => ['fun', 'romantic', 'special'].map((x) => [x, a('gf.cat.' + x)] as [string, string]) },
      { k: 'sort', type: 'number', step: '1' }, { k: 'active', type: 'bool' }],
  }),
  games: () => ({
    table: 'games', pk: 'slug', title: a('nav.games'), hint: a('hint.games'), order: [['sort', true]], noCreate: true,
    rowTitle: (r) => `${r.icon} ${tl(r.name) || r.slug}`, rowSub: (r) => `👥 ${r.seats} · ⏱ ${r.turn_seconds} sn · ${r.bots ? '🤖' : ''}`, badges: (r) => [yesNo(r.active, 'active', 'passive')],
    fields: [{ k: 'name', type: 'i18n', required: true }, { k: 'description', type: 'i18nArea' }, { k: 'icon', type: 'text' },
      { k: 'turn_seconds', type: 'number', step: '5', label: a('f.turn_seconds') }, { k: 'bots', type: 'bool', label: a('f.bots') },
      { k: 'sort', type: 'number', step: '1' }, { k: 'active', type: 'bool' }],
  }),
  tournaments: () => ({
    table: 'tournaments', title: a('nav.tournaments'), hint: a('hint.tournaments'), order: [['starts_at', false]],
    rowTitle: (r) => tl(r.title) || r.game, rowSub: (r) => `${r.game} · ${fmtDate(r.starts_at)} → ${fmtDate(r.ends_at)}`,
    badges: (r) => [yesNo(r.active && new Date(r.ends_at) > new Date(), 'active', 'passive')],
    defaults: { game: 'okey', min_games: 3, active: true, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 7 * 864e5).toISOString() },
    extra: (r) => r.id ? `<div class="extra"><button type="button" class="btn btn-sm btn-ghost" data-tlb>🏆 ${esc(a('tn.leaders'))}</button><ol class="tlb"></ol></div>` : '',
    actions: (form, r) => form.querySelector('[data-tlb]')?.addEventListener('click', async () => {
      const { data } = await c.rpc('game_leaderboard', { g: r.game, since: r.starts_at, till: r.ends_at, lim: 10, min_games: r.min_games });
      form.querySelector('.tlb')!.innerHTML = (data ?? []).map((x: any) => `<li>@${esc(x.username)} · ${x.points} ${esc(a('tn.pts'))} (${x.wins}/${x.games})</li>`).join('') || `<li>—</li>`;
    }),
    fields: [{ k: 'game', type: 'select', options: () => [['okey', 'Okey'], ['batak', 'Batak'], ['tavla', 'Tavla'], ['satranc', 'Satranç']] as [string, string][] },
      { k: 'title', type: 'i18n', required: true }, { k: 'description', type: 'i18nArea' }, { k: 'prize', type: 'i18n', label: a('f.prize') },
      { k: 'starts_at', type: 'datetime', label: a('f.starts_at') }, { k: 'ends_at', type: 'datetime', label: a('f.ends_at') },
      { k: 'min_games', type: 'number', step: '1', label: a('f.min_games') }, { k: 'active', type: 'bool' }],
  }),
  blog: () => ({
    table: 'blog_posts', title: a('nav.blog'), hint: a('hint.blog'), order: [['published_at', false]],
    rowTitle: (r) => tl(r.title) || r.slug, rowSub: (r) => `${fmtDate(r.published_at)} · 👁 ${r.views ?? 0}${(r.tags ?? []).length ? ' · #' + r.tags.join(' #') : ''}`,
    badges: (r) => [yesNo(r.published, 'published', 'draft')],
    viewUrl: (r) => href(`${L}/blog/p/?s=${encodeURIComponent(r.slug)}`),
    defaults: { published: false, published_at: new Date().toISOString() },
    fields: [{ k: 'title', type: 'i18n', required: true }, { k: 'slug', type: 'slug', from: 'title', required: true },
      { k: 'summary', type: 'i18n' }, { k: 'body', type: 'i18nArea', label: a('f.blog_body') }, { k: 'cover_url', type: 'url', full: true },
      { k: 'tags', type: 'csv' }, { k: 'product_slugs', type: 'products', label: a('f.blog_products') },
      { k: 'published_at', type: 'datetime' }, { k: 'published', type: 'bool' }],
  }),
  events: () => ({
    table: 'events', title: a('nav.events'), hint: a('hint.events'), order: [['starts_at', false]],
    rowTitle: (r) => `${({ live: '🔴', early: '⚡', beta: '🧪', other: '📅' } as any)[r.kind] ?? ''} ${tl(r.title)}`, rowSub: (r) => `${fmtDate(r.starts_at)}${r.gold_only ? ' · ★ Gold' : ''}`,
    badges: (r) => [yesNo(r.active, 'active', 'passive')],
    defaults: { kind: 'live', gold_only: false, active: true, starts_at: new Date(Date.now() + 864e5).toISOString() },
    fields: [{ k: 'kind', type: 'select', options: () => ['live', 'early', 'beta', 'other'].map((x) => [x, a('ev.' + x)] as [string, string]) },
      { k: 'title', type: 'i18n', required: true }, { k: 'description', type: 'i18nArea' }, { k: 'cover_url', type: 'url' },
      { k: 'starts_at', type: 'datetime', label: a('f.starts_at') }, { k: 'ends_at', type: 'datetime', label: a('f.ends_at'), nullable: true },
      { k: 'link', type: 'url', label: a('f.ev_link'), full: true },
      { k: 'product_slug', type: 'select', nullable: true, options: () => [['', '—'], ...productOpts] },
      { k: 'active', type: 'bool' }],
  }),
  ideas: () => ({
    table: 'ideas', title: a('nav.ideas'), hint: a('hint.ideas'), noCreate: true,
    load: async () => {
      const { data, error } = await c.from('ideas').select('*, profiles!ideas_user_id_fkey(username), idea_votes(count)').order('created_at', { ascending: false });
      if (error) throw error; return (data ?? []).map((r: any) => ({ ...r, votes: r.idea_votes?.[0]?.count ?? 0 })).sort((x: any, y: any) => y.votes - x.votes);
    },
    rowTitle: (r) => `👍 ${r.votes} · ${r.title}`, rowSub: (r) => `@${r.profiles?.username ?? '?'} · ${fmtDate(r.created_at)} · ${a('idea.cat.' + r.category)}`,
    badges: (r) => [[a('idea.st.' + r.status), r.status === 'open' ? 'badge-accent' : r.status === 'done' ? 'badge-gold' : ''], ...(r.hidden ? [[a('hidden')] as [string]] : [])],
    csv: ['title', 'body', 'category', 'status', 'votes', 'created_at'],
    fields: [{ k: 'title', type: 'readonly' }, { k: 'body', type: 'readonly' }, { k: 'category', type: 'readonly' },
      { k: 'status', type: 'select', options: () => ['open', 'planned', 'in_progress', 'done', 'declined'].map((x) => [x, a('idea.st.' + x)] as [string, string]) },
      { k: 'admin_note', type: 'textarea', label: a('f.admin_note'), nullable: true }, { k: 'hidden', type: 'bool', label: a('f.hide') }],
  }),
  verify: () => ({
    table: 'verify_requests', pk: 'user_id', title: a('nav.verify'), hint: a('hint.verify'), noCreate: true,
    load: async () => {
      const { data, error } = await c.from('verify_requests').select('*, profiles(username, display_name, gold_until)').order('created_at', { ascending: false });
      if (error) throw error; return data ?? [];
    },
    rowTitle: (r) => `${r.profiles?.display_name || ''} @${r.profiles?.username ?? '?'}`, rowSub: (r) => `${fmtDate(r.created_at)}${r.profiles?.gold_until && new Date(r.profiles.gold_until) > new Date() ? ' · ★ Gold' : ''}`,
    badges: (r) => [[a('app.' + r.status), r.status === 'pending' ? 'badge-accent' : r.status === 'approved' ? 'badge-gold' : '']],
    viewUrl: (r) => href(`${L}/u/?n=${encodeURIComponent(r.profiles?.username ?? '')}`),
    fields: [{ k: 'note', type: 'readonly' }, { k: 'link', type: 'readonly' },
      { k: 'status', type: 'select', options: () => ['pending', 'approved', 'rejected'].map((x) => [x, a('app.' + x)] as [string, string]) },
      { k: 'admin_note', type: 'textarea', label: a('f.admin_note'), nullable: true }],
    afterSave: () => refreshBadges(),
  }),
  newsletter: () => ({
    table: 'newsletter', pk: 'email', title: a('nav.newsletter'), hint: a('hint.newsletter'), noCreate: true, order: [['created_at', false]],
    rowTitle: (r) => r.email, rowSub: (r) => `${r.lang.toUpperCase()} · ${fmtDate(r.created_at)}`, badges: (r) => [yesNo(r.active, 'active', 'passive')],
    csv: ['email', 'lang', 'active', 'created_at'],
    fields: [{ k: 'email', type: 'readonly' }, { k: 'lang', type: 'select', options: () => LANGS.map((l) => [l, l.toUpperCase()] as [string, string]) }, { k: 'active', type: 'bool' }],
  }),
  repApps: () => ({
    table: 'rep_applications', title: a('nav.repApps'), hint: a('hint.repApps'), noCreate: true,
    load: async () => {
      const { data, error } = await c.from('rep_applications').select('*, profiles(username, display_name)').order('created_at', { ascending: false });
      if (error) throw error; return data ?? [];
    },
    rowTitle: (r) => `${r.full_name} (@${r.profiles?.username ?? '?'})`, rowSub: (r) => `${fmtDate(r.created_at)} · ${r.city ?? ''} · ${r.audience ?? ''}`,
    badges: (r) => [[a('app.' + r.status), r.status === 'pending' ? 'badge-accent' : r.status === 'approved' ? 'badge-gold' : '']],
    csv: ['full_name', 'phone', 'city', 'channels', 'audience', 'motivation', 'status', 'created_at'],
    fields: [{ k: 'full_name', type: 'readonly' }, { k: 'phone', type: 'readonly' }, { k: 'city', type: 'readonly' }, { k: 'gumroad_email', type: 'readonly' },
      { k: 'audience', type: 'readonly' }, { k: 'channels', type: 'readonly' }, { k: 'motivation', type: 'readonly' },
      { k: 'admin_note', type: 'textarea', nullable: true }],
    extra: (r) => r.status !== 'pending' ? '' : `<div class="card approve"><b>${esc(a('app.approveTitle'))}</b>
      <div class="form-grid"><div class="field"><label>${esc(a('f.ref_code'))}</label><input name="x_code" value="${esc((r.profiles?.username ?? '').toLowerCase())}" pattern="[a-zA-Z0-9_\-]{2,40}"></div>
      <div class="field"><label>${esc(a('f.gumroad_affiliate_id'))}</label><input name="x_aff" placeholder="${esc(a('app.affHint'))}"></div></div>
      <div class="form-btns"><button type="button" class="btn btn-primary" data-approve>✓ ${esc(a('app.approve'))}</button>
      <button type="button" class="btn btn-ghost" data-reject>✕ ${esc(a('app.reject'))}</button></div></div>`,
    actions: (form, r, reload) => {
      form.querySelector('[data-approve]')?.addEventListener('click', async () => {
        const code = (form.elements.namedItem('x_code') as HTMLInputElement).value.trim();
        const aff = (form.elements.namedItem('x_aff') as HTMLInputElement).value.trim();
        const { error } = await c.rpc('approve_rep_application', { app: r.id, code, affiliate: aff || null });
        if (error) return toast(/duplicate|unique/i.test(error.message) ? a('app.codeTaken') : errMsg(error), 'err');
        toast(a('app.approved')); loadOptions(); reload();
      });
      form.querySelector('[data-reject]')?.addEventListener('click', async () => {
        const note = (form.elements.namedItem('f_admin_note') as HTMLTextAreaElement).value.trim() || null;
        const { error } = await c.from('rep_applications').update({ status: 'rejected', decided_at: new Date().toISOString(), admin_note: note }).eq('id', r.id);
        if (error) return toast(errMsg(error), 'err');
        toast(a('app.rejected')); reload();
      });
    },
  }),
  repSales: () => ({
    table: 'rep_sales', title: a('nav.repSales'), hint: a('hint.repSales'), order: [['month', false]],
    rowTitle: (r) => `${repOpts.find(([id]) => id === r.rep_id)?.[1] ?? r.rep_id} · ${new Date(r.month + 'T00:00:00').toLocaleDateString(L, { month: 'long', year: 'numeric' })}`,
    rowSub: (r) => `${r.sales} + ${r.gold_subs} Gold · ${r.revenue} → ${r.commission} ${r.currency}`,
    defaults: { month: new Date().toISOString().slice(0, 8) + '01', currency: 'USD', sales: 0, gold_subs: 0, revenue: 0, commission: 0 },
    csv: ['rep_id', 'month', 'sales', 'gold_subs', 'revenue', 'commission', 'currency', 'note'],
    fields: [{ k: 'rep_id', type: 'select', options: () => repOpts, label: a('nav.reps') }, { k: 'month', type: 'date', label: a('f.month') },
      { k: 'sales', type: 'number', step: '1', label: a('f.sales') }, { k: 'gold_subs', type: 'number', step: '1', label: a('f.gold_subs') },
      { k: 'revenue', type: 'number', step: '0.01', label: a('f.revenue') }, { k: 'commission', type: 'number', step: '0.01', label: a('f.commission') },
      { k: 'currency', type: 'select', options: currencies }, { k: 'note', type: 'text', nullable: true, full: true }],
  }),
  users: () => userEntity(false),
  reps: () => userEntity(true),
  reviews: () => ({
    table: 'reviews', title: a('nav.reviews'), hint: a('hint.reviews'), noCreate: true,
    load: async () => { const { data, error } = await c.from('reviews').select('*, profiles(username, display_name)').order('created_at', { ascending: false }); if (error) throw error; return data ?? []; },
    rowTitle: (r) => `${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)} · ${productOpts.find(([s]) => s === r.product_slug)?.[1] ?? r.product_slug}`,
    rowSub: (r) => `@${r.profiles?.username ?? '?'} · ${fmtDate(r.created_at)} · ${(r.body ?? '').slice(0, 80)}`,
    badges: (r) => [...(r.hidden ? [[a('rv.hidden'), 'badge-accent']] as [string, string][] : []), ...(r.reply ? [[a('rv.replied')]] as [string][] : [])],
    csv: ['product_slug', 'rating', 'body', 'reply', 'hidden', 'created_at'],
    fields: [{ k: 'rating', type: 'readonly' }, { k: 'body', type: 'readonly' }, { k: 'reply', type: 'textarea', nullable: true }, { k: 'hidden', type: 'bool' }],
  }),
  purchases: () => ({
    table: 'purchases', title: a('nav.purchases'), hint: a('hint.purchases'), noCreate: true, order: [['purchased_at', false]],
    rowTitle: (r) => `${productOpts.find(([s]) => s === r.product_slug)?.[1] ?? r.product_name ?? r.product_permalink ?? '?'}`,
    rowSub: (r) => `${r.email ?? ''} · ${fmtDate(r.purchased_at)} · $${r.price}`,
    badges: (r) => [...(r.refunded ? [[a('gr.refund'), 'badge-accent']] as [string, string][] : []), ...(r.is_sub ? [['Gold/abonelik', 'badge-gold']] as [string, string][] : []),
      ...(!r.product_slug ? [[a('pu.unlinked')]] as [string][] : []), [r.source === 'ping' ? '⚡' : '📥']],
    csv: ['sale_id', 'email', 'product_slug', 'product_name', 'price', 'license_key', 'is_sub', 'refunded', 'purchased_at'],
    extra: () => `<div class="extra"><button type="button" class="btn btn-sm btn-ghost" data-relink>${esc(a('pu.relink'))}</button></div>`,
    actions: (form, _r, reload) => form.querySelector('[data-relink]')?.addEventListener('click', async () => {
      const { data, error } = await c.rpc('relink_purchases'); if (error) return toast(errMsg(error), 'err');
      toast(a('pu.relinked').replace('{n}', String(data ?? 0))); reload();
    }),
    fields: [{ k: 'email', type: 'readonly' }, { k: 'product_name', type: 'readonly' }, { k: 'license_key', type: 'readonly' },
      { k: 'product_slug', type: 'select', options: () => [['', '—'], ...productOpts], nullable: true }, { k: 'refunded', type: 'bool' }],
  }),
  repNews: () => ({
    table: 'rep_announcements', title: a('nav.repNews'), order: [['created_at', false]],
    rowTitle: (r) => tl(r.title), rowSub: (r) => fmtDate(r.created_at), badges: (r) => [yesNo(r.active, 'active', 'passive')], defaults: { active: true },
    fields: [{ k: 'title', type: 'i18n', required: true }, { k: 'body', type: 'i18nArea' }, { k: 'active', type: 'bool' }],
  }),
  pages: () => ({
    table: 'pages', pk: 'slug', title: a('nav.pages'), hint: a('hint.pages'), order: [['sort', true]],
    rowTitle: (r) => tl(r.title), rowSub: (r) => `/page/?s=${r.slug} · ${fmtDate(r.updated_at)}`, badges: (r) => [yesNo(r.published)],
    viewUrl: (r) => href(`${L}/page/?s=${encodeURIComponent(r.slug)}`), defaults: { published: true, in_footer: true, sort: 100 },
    fields: [{ k: 'title', type: 'i18n', required: true }, { k: 'slug', type: 'slug', required: true }, { k: 'sort', type: 'number', step: '1' },
      { k: 'body', type: 'i18nArea' }, { k: 'published', type: 'bool' }, { k: 'in_footer', type: 'bool' }],
  }),
};

let pfRepOpts: [string, string][] = [];
function userEntity(reps: boolean): Entity {
  const roles = () => (['user', 'rep', 'admin'] as const).map((r) => [r, a('role.' + r)] as [string, string]);
  const levels = () => (['bronze', 'silver', 'gold'] as const).map((r) => [r, a('lvl.' + r)] as [string, string]);
  const base: Field[] = [
    { k: 'email', type: 'readonly' }, { k: 'created_at', type: 'readonly', show: 'date' }, { k: 'last_sign_in_at', type: 'readonly', show: 'date' },
    { k: 'birth_date', type: 'readonly' },
  ];
  const repFields: Field[] = [
    { k: 'ref_code', type: 'text', nullable: true, pattern: '[a-zA-Z0-9_\\-]{2,40}' }, { k: 'gumroad_affiliate_id', type: 'text', nullable: true },
    { k: 'gumroad_email', type: 'email', nullable: true },
    { k: 'rep_level', type: 'select', options: levels }, { k: 'commission_rate', type: 'number', step: '0.5' },
  ];
  const userFields: Field[] = [
    { k: 'username', type: 'text', required: true, pattern: '[a-zA-Z0-9_]{3,24}' }, { k: 'display_name', type: 'text', nullable: true },
    { k: 'role', type: 'select', options: roles },
    { k: 'is_verified', type: 'bool' }, { k: 'is_blocked', type: 'bool' },
    { k: 'referred_by', type: 'select', options: () => pfRepOpts, nullable: true },
  ];
  return {
    table: 'profiles', title: a(reps ? 'nav.reps' : 'nav.users'), hint: a(reps ? 'hint.reps' : 'hint.users'), noCreate: true, noDelete: true,
    load: async () => {
      const { data, error } = await c.rpc('admin_users'); if (error) throw error;
      pfRepOpts = [['', a('pf.none')], ...(data ?? []).filter((r: any) => r.role === 'rep').map((r: any) => [r.id, '@' + r.username] as [string, string])];
      return data ?? [];
    },
    filter: reps ? (r) => r.role === 'rep' : undefined,
    rowTitle: (r) => `${r.display_name || r.username}${r.is_verified ? ' ✔' : ''}`,
    rowSub: (r) => `@${r.username} · ${r.email ?? ''}${reps ? ` · %${r.commission_rate} · ${r.ref_code ?? '—'} · 👥 ${r.portfolio ?? 0}` : ''}${!reps && r.rep_username ? ` · 🤝 @${r.rep_username}` : ''}`,
    badges: (r) => [[a('role.' + r.role), r.role === 'admin' ? 'badge-accent' : ''] as [string, string],
      ...(r.gold_until && new Date(r.gold_until) > new Date() ? [['★ Gold', 'badge-gold'] as [string, string]] : []),
      ...(r.is_blocked ? [['⛔']] as [string][] : []),
      ...(r.role === 'rep' && r.rate_synced === false ? [[a('gr.needSync'), 'badge-accent']] as [string, string][] : [])],
    csv: ['username', 'display_name', 'email', 'role', 'ref_code', 'rep_level', 'commission_rate', 'is_verified', 'is_blocked', 'gold_until', 'created_at', 'last_sign_in_at'],
    fields: reps ? [...base, { k: 'display_name', type: 'text', nullable: true }, ...repFields] : [...base, ...userFields, ...repFields],
    extra: (r) => `<div class="extra">

      ${r.ref_code ? `<span class="muted small">${esc(a('refLink'))}:</span> <code>${esc(location.origin + href(`tr/?ref=${r.ref_code}`))}</code>
      <button type="button" class="btn btn-sm btn-ghost" data-copy="${esc(location.origin + href(`tr/?ref=${r.ref_code}`))}">${esc(a('copy'))}</button>` : ''}
      ${r.role === 'rep' ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="${esc(href(`${L}/rep/panel/?as=${encodeURIComponent(r.username)}`))}">👁 ${esc(a('asRep'))}</a>` : ''}</div>`,
  };
}

// ─── Site ayarları ────────────────────────────────────────────────────────
const settingGroups: { key: string; title: string; hint?: string; fields: Field[] }[] = [
  { key: 'general', title: 'set.general', fields: [
    { k: 'site_name', type: 'text' }, { k: 'contact_email', type: 'email' }, { k: 'whatsapp', type: 'text' }, { k: 'instagram', type: 'text' },
    { k: 'youtube', type: 'text' }, { k: 'tiktok', type: 'text' }, { k: 'x', type: 'text' }, { k: 'telegram', type: 'text' }, { k: 'accent', type: 'color' }] },
  { key: 'announcement', title: 'set.announcement', fields: [
    { k: 'enabled', type: 'bool' }, { k: 'text', type: 'i18n' }, { k: 'link', type: 'url' }, { k: 'color', type: 'color' }] },
  { key: 'home', title: 'set.home', hint: 'set.homeHint', fields: [
    { k: 'hero_kicker', type: 'i18n', def: 'hero.kicker' }, { k: 'hero_title', type: 'i18n', def: 'hero.title' }, { k: 'hero_text', type: 'i18n', def: 'hero.text' },
    { k: 'show_campaign', type: 'bool' }, { k: 'show_featured', type: 'bool' }, { k: 'show_app', type: 'bool' },
    { k: 'show_categories', type: 'bool' }, { k: 'show_why', type: 'bool' }, { k: 'show_reps', type: 'bool' }] },
  { key: 'reps', title: 'set.reps', hint: 'set.repsHint', fields: [
    { k: 'auto_level', type: 'bool' }, { k: 'show_earnings', type: 'bool' },
    { k: 'silver_at', type: 'number', step: '1' }, { k: 'gold_at', type: 'number', step: '1' },
    { k: 'rate_bronze', type: 'number', step: '0.5' }, { k: 'rate_silver', type: 'number', step: '0.5' }, { k: 'rate_gold', type: 'number', step: '0.5' },
    { k: 'rate_tokens', type: 'number', step: '1' },
    { k: 'prize', type: 'i18n' }, { k: 'share_text', type: 'i18n', def: 'rep.shareDefault' }] },
  { key: 'features', title: 'set.features', fields: [
    { k: 'maintenance', type: 'bool' }, { k: 'meet', type: 'bool' }, { k: 'reps', type: 'bool' }, { k: 'app_banner', type: 'bool' },
    { k: 'tokens', type: 'bool' }, { k: 'token_cashout', type: 'bool' }, { k: 'live_sales', type: 'bool' }, { k: 'ai_assistant', type: 'bool' }] },
];

async function settings() {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.settings'))}</h2></div><p class="muted">${esc(a('loading'))}</p>`;
  const { data, error } = await c.from('site_settings').select('key,value');
  if (error) { main().innerHTML += `<p class="notice err">${esc(errMsg(error))}</p>`; return; }
  const vals: Record<string, any> = Object.fromEntries((data ?? []).map((r: any) => [r.key, r.value]));
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.settings'))}</h2></div>` + settingGroups.map((g) => `
    <form class="card adm-form" data-key="${g.key}"><h3>${esc(a(g.title))}</h3>${g.hint ? `<p class="muted small">${esc(a(g.hint))}</p>` : ''}
      <div class="form-grid">${g.fields.map((f) => fieldHtml(f, vals[g.key]?.[f.k])).join('')}</div>
      <div class="form-btns"><button class="btn btn-primary" type="submit">${esc(a('save'))}</button></div></form>`).join('');
  main().querySelectorAll<HTMLFormElement>('form[data-key]').forEach((form) => form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const g = settingGroups.find((x) => x.key === form.dataset.key)!;
    const value = { ...(vals[g.key] ?? {}) };
    for (const f of g.fields) {
      value[f.k] = readField(form, f);
      // Varsayılan yazıyla aynıysa kaydetme (Çeviri metinlerinden değişince orası geçerli olsun)
      if (f.def && value[f.k] && typeof value[f.k] === 'object') for (const l of LANGS) if (value[f.k][l] === DICTS[l]?.[f.def]) value[f.k][l] = '';
    }
    if (g.key === 'features') value.token_cashout = false; // şirket kurulana kadar kapalı (proje kuralı)
    const { error } = await c.from('site_settings').upsert({ key: g.key, value });
    if (error) return toast(errMsg(error), 'err');
    vals[g.key] = value; localStorage.removeItem('ks_site');
    toast(a('saved'));
  }));
  // Nakde çevirme şirket kurulana kadar açılamaz
  const cash = main().querySelector<HTMLInputElement>('[name="f_token_cashout"]');
  if (cash) { cash.checked = false; cash.disabled = true; }
}

// ─── Çeviri metinleri ─────────────────────────────────────────────────────
async function translations() {
  let lang = L;
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.translations'))}</h2><div class="sec-act">
      <select class="tr-lang">${LANGS.map((l) => `<option value="${l}" ${l === lang ? 'selected' : ''}>${l.toUpperCase()}</option>`).join('')}</select>
      <input type="search" class="adm-search" placeholder="${esc(a('search'))}">
      <label class="check" style="margin:0"><input type="checkbox" class="tr-changed"> ${esc(a('tr.changedOnly'))}</label>
      <button class="btn btn-primary btn-sm tr-save">${esc(a('save'))}</button></div></div>
    <p class="notice">${esc(a('hint.translations'))}</p><div class="card list tr-list"><p class="muted">${esc(a('loading'))}</p></div>`;
  const { data, error } = await c.from('i18n_overrides').select('lang,key,value');
  if (error) { main().querySelector('.tr-list')!.innerHTML = `<p class="notice err">${esc(errMsg(error))}</p>`; return; }
  const ov: Record<string, Record<string, string>> = {};
  (data ?? []).forEach((r: any) => ((ov[r.lang] ??= {})[r.key] = r.value));
  const keys = Object.keys(DICTS.tr).filter((k) => k !== 'lang.name');
  const box = main().querySelector<HTMLElement>('.tr-list')!;
  const search = main().querySelector<HTMLInputElement>('.adm-search')!;
  const changedOnly = main().querySelector<HTMLInputElement>('.tr-changed')!;
  const draw = () => {
    const q = search.value.toLocaleLowerCase(L);
    const d = DICTS[lang] ?? {};
    const shown = keys.filter((k) => (!changedOnly.checked || ov[lang]?.[k] != null)
      && (!q || (k + ' ' + (d[k] ?? DICTS.tr[k]) + ' ' + (ov[lang]?.[k] ?? '')).toLocaleLowerCase(L).includes(q)));
    box.innerHTML = shown.map((k) => `<div class="tr-row">
      <div><code class="small">${esc(k)}</code><div class="muted small">${esc(d[k] ?? DICTS.tr[k])}</div></div>
      <textarea rows="1" data-k="${esc(k)}">${esc(ov[lang]?.[k] ?? d[k] ?? DICTS.tr[k])}</textarea></div>`).join('') || `<p class="muted">${esc(a('empty'))}</p>`;
  };
  main().querySelector<HTMLSelectElement>('.tr-lang')!.addEventListener('change', (e) => { lang = (e.target as HTMLSelectElement).value; draw(); });
  search.addEventListener('input', draw); changedOnly.addEventListener('change', draw);
  main().querySelector('.tr-save')!.addEventListener('click', async () => {
    const d = DICTS[lang] ?? {};
    const up: any[] = []; const del: string[] = [];
    box.querySelectorAll<HTMLTextAreaElement>('textarea[data-k]').forEach((t) => {
      const k = t.dataset.k!; const v = t.value.trim(); const had = ov[lang]?.[k];
      if (v && v !== (d[k] ?? DICTS.tr[k]) && v !== had) up.push({ lang, key: k, value: v });
      if ((!v || v === (d[k] ?? DICTS.tr[k])) && had != null) del.push(k);
    });
    if (up.length) { const { error } = await c.from('i18n_overrides').upsert(up); if (error) return toast(errMsg(error), 'err'); }
    if (del.length) { const { error } = await c.from('i18n_overrides').delete().eq('lang', lang).in('key', del); if (error) return toast(errMsg(error), 'err'); }
    up.forEach((r) => ((ov[lang] ??= {})[r.key] = r.value)); del.forEach((k) => delete ov[lang]?.[k]);
    localStorage.removeItem('ks_site');
    toast(`${a('saved')} (${up.length + del.length})`); draw();
  });
  draw();
}

// ─── Özet ve istatistikler ────────────────────────────────────────────────
async function stats(): Promise<any> {
  const { data, error } = await c.rpc('admin_stats');
  if (error) throw error;
  return data;
}
const statCard = (label: string, v: any) => `<div class="card stat"><span class="muted small">${esc(label)}</span><b>${esc(v ?? '–')}</b></div>`;

async function dashboard() {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.dashboard'))}</h2></div><p class="muted">${esc(a('dash.welcome'))}</p><div class="stats"></div>
    <div class="dash-grid"><div class="card"><h3>${esc(a('dash.todo'))}</h3><ul class="todo"></ul></div>
    <div class="card"><h3>${esc(a('dash.quick'))}</h3><div class="quick">
      <a class="btn btn-sm" href="#products">+ ${esc(a('nav.products'))}</a><a class="btn btn-sm" href="#campaigns">+ ${esc(a('nav.campaigns'))}</a>
      <a class="btn btn-sm" href="#settings">${esc(a('nav.settings'))}</a><a class="btn btn-sm" href="#users">${esc(a('nav.users'))}</a>
      <a class="btn btn-sm" href="#translations">${esc(a('nav.translations'))}</a><a class="btn btn-sm" href="#stats">${esc(a('nav.stats'))}</a></div></div></div>`;
  try {
    const s = await stats();
    main().querySelector('.stats')!.innerHTML = [
      ['st.products', s.products], ['st.published', s.published], ['st.users', s.users], ['st.reps', s.reps],
      ['st.viewsToday', s.views_today], ['st.views7', s.views_7d], ['st.campaigns', s.campaigns],
    ].map(([k, v]) => statCard(a(k), v)).join('');
    const [{ data: st }, users] = await Promise.all([c.from('site_settings').select('value').eq('key', 'general').maybeSingle(), c.rpc('admin_users')]);
    const { data: pend } = await c.rpc('admin_pending_apps');
    const rem: any = (await refreshBadges()) ?? {};
    const todo: [boolean, string, string][] = [
      [Number(pend) > 0, 'dash.todo.apps', '#repApps'],
      [!!rem.ping_setup, 'gr.rem.ping', '#gumroad'],
      [!!rem.report_due, 'gr.rem.report', '#gumroad'],
      [rem.rate_sync > 0, 'gr.rem.rate', '#gumroad'],
      [rem.unmatched > 0, 'gr.rem.unmatched', '#gumroad'],
      [!st?.value?.contact_email, 'dash.todo.contact', '#settings'],
      [(users.data ?? []).some((u: any) => u.role === 'rep' && !u.gumroad_affiliate_id), 'dash.todo.affiliate', '#reps'],
      [!s.campaigns, 'dash.todo.campaign', '#campaigns'],
      [true, 'dash.todo.pages', '#pages'],
    ];
    main().querySelector('.todo')!.innerHTML = todo.filter(([show]) => show).map(([, k, h]) => `<li><a class="link" href="${h}">${esc(a(k).replace('{n}', String(k === 'gr.rem.rate' ? rem.rate_sync : k === 'gr.rem.unmatched' ? rem.unmatched : pend)))} →</a></li>`).join('');
  } catch (err) { main().querySelector('.stats')!.innerHTML = `<p class="notice err">${esc(errMsg(err))}</p>`; }
}

async function statsPage() {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.stats'))}</h2></div><p class="muted">${esc(a('loading'))}</p>`;
  try {
    const s = await stats();
    const daily: { d: string; n: number }[] = s.daily ?? [];
    const max = Math.max(1, ...daily.map((x) => x.n));
    const table = (rows: any[], key: string) => rows?.length ? `<table class="mini">${rows.map((r) => `<tr><td>${esc(r[key])}</td><td>${r.n}</td></tr>`).join('')}</table>` : `<p class="muted">${esc(a('st.none'))}</p>`;
    main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.stats'))}</h2></div>
      <div class="stats">${[['st.viewsToday', s.views_today], ['st.views7', s.views_7d], ['st.views30', s.views_30d],
        ['st.mobile', s.views_30d ? Math.round((s.mobile_30d / s.views_30d) * 100) + '%' : '–'], ['st.users', s.users], ['st.users7', s.users_7d],
        ['st.reps', s.reps]].map(([k, v]) => statCard(a(k), v)).join('')}</div>
      <div class="card" style="margin-top:1rem"><h3>${esc(a('st.daily'))}</h3>
        <div class="bars">${daily.length ? daily.map((x) => `<div class="vbar" title="${esc(x.d)}: ${x.n}"><span style="height:${(x.n / max) * 100}%"></span><small>${esc(x.d.slice(5))}</small></div>`).join('') : `<p class="muted">${esc(a('st.none'))}</p>`}</div></div>
      <div class="dash-grid"><div class="card"><h3>${esc(a('st.topPages'))}</h3>${table(s.top_pages, 'path')}</div>
        <div class="card"><h3>${esc(a('st.topRefs'))}</h3>${table(s.top_refs, 'ref')}</div></div>
      <div class="card" style="margin-top:1rem"><h3>${esc(a('st.export'))}</h3><div class="quick">
        <button class="btn btn-sm" data-x="products">${esc(a('nav.products'))}</button><button class="btn btn-sm" data-x="users">${esc(a('nav.users'))}</button>
        <button class="btn btn-sm" data-x="views">${esc(a('st.views30'))}</button><button class="btn btn-sm" data-x="audit">${esc(a('nav.audit'))}</button></div></div>`;
    main().querySelectorAll<HTMLButtonElement>('[data-x]').forEach((b) => b.addEventListener('click', async () => {
      const x = b.dataset.x;
      if (x === 'products') { const { data } = await c.from('products').select('*').order('sort'); downloadCsv('urunler', data ?? [], ['slug', 'title', 'category', 'price', 'currency', 'gumroad_url', 'published', 'featured', 'created_at']); }
      if (x === 'users') { const { data } = await c.rpc('admin_users'); downloadCsv('uyeler', data ?? [], ['username', 'display_name', 'email', 'role', 'ref_code', 'commission_rate', 'is_verified', 'is_blocked', 'gold_until', 'created_at', 'last_sign_in_at']); }
      if (x === 'views') { const { data } = await c.from('page_views').select('at,path,lang,ref,mobile').gte('at', new Date(Date.now() - 30 * 864e5).toISOString()).order('at', { ascending: false }).limit(50000); downloadCsv('ziyaretler', data ?? [], ['at', 'path', 'lang', 'ref', 'mobile']); }
      if (x === 'audit') { const { data } = await c.from('audit_log').select('*').order('at', { ascending: false }).limit(50000); downloadCsv('islem-kayitlari', data ?? [], ['at', 'actor_name', 'table_name', 'action', 'row_key']); }
    }));
  } catch (err) { main().innerHTML += `<p class="notice err">${esc(errMsg(err))}</p>`; }
}

// ─── İşlem kayıtları ──────────────────────────────────────────────────────
async function audit() {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.audit'))}</h2></div><div class="card list"><p class="muted">${esc(a('loading'))}</p></div>`;
  const { data, error } = await c.from('audit_log').select('*').order('at', { ascending: false }).limit(300);
  const box = main().querySelector('.list')!;
  if (error) { box.innerHTML = `<p class="notice err">${esc(errMsg(error))}</p>`; return; }
  box.innerHTML = (data ?? []).length ? `<table class="mini full"><tr><th>${esc(a('audit.when'))}</th><th>${esc(a('audit.who'))}</th><th>${esc(a('audit.action'))}</th><th>${esc(a('audit.table'))}</th><th></th></tr>
    ${(data ?? []).map((r: any) => `<tr><td>${esc(fmtDate(r.at))}</td><td>${esc(r.actor_name ?? 'sistem')}</td><td>${esc(a('audit.' + r.action))}</td><td>${esc(r.table_name)}</td><td><code>${esc(r.row_key ?? '')}</code></td></tr>`).join('')}</table>`
    : `<p class="muted">${esc(a('empty'))}</p>`;
}

// ─── Sıradaki özellikler ──────────────────────────────────────────────────
function soon() {
  const items: [string, number, string][] = [
    ['soon.social', 4, '👥'], ['soon.meet', 4, '💞'], ['soon.messages', 4, '💬'], ['soon.moderation', 4, '🛡️'],
    ['soon.tokens', 5, '🪙'], ['soon.badges', 5, '🎖️'], ['soon.invite', 5, '🎁'], ['soon.games', 5, '🎮'],
    ['soon.ai', 6, '🤖'], ['soon.blog', 6, '📰'], ['soon.newsletter', 6, '✉️'], ['soon.ideas', 6, '💡'], ['soon.support', 6, '🛟'], ['soon.push', 6, '🔔'],
  ];
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.soon'))}</h2></div><p class="muted">${esc(a('soon.text'))}</p>
    <div class="soon">${items.map(([k, p, ico]) => `<div class="card"><span class="ico">${ico}</span><b>${esc(a(k))}</b><span class="badge">${esc(a('soon.phase'))} ${p}</span></div>`).join('')}</div>`;
}

// ─── Gumroad bağlantısı: otomatik satış (Ping), rapor yükleme, hatırlatmalar ─
const PING_BASE = 'https://ltefzphlamkkzgcdspim.supabase.co/functions/v1/gumroad-ping';
type ColKey = 'sale_id' | 'commission' | 'refunded' | 'renewal' | 'is_sub' | 'affiliate' | 'email' | 'permalink' | 'license_key' | 'date' | 'product' | 'price' | 'ref' | 'country';
const COLS: [ColKey, RegExp][] = [
  ['sale_id', /^(purchase|sale|order)[ _-]?(id|number)$|^id$/i],
  ['commission', /affiliate.*(commission|credit|amount|earn|cut|fee)/i],
  ['refunded', /refund/i],
  ['renewal', /recurring charge|renewal|is recurring/i],
  ['is_sub', /subscription|recurrence|recurring/i],
  ['affiliate', /affiliate/i],
  ['email', /buyer email|purchase email|purchaser email|^e-?mail/i],
  ['permalink', /permalink|product id/i],
  ['license_key', /license/i],
  ['date', /(purchase|sale|order|created).*(date|time)|^date$|^created/i],
  ['product', /item name|product( name)?$|^item$|^product title/i],
  ['price', /^(sale price|price|subtotal|total|amount|net total)/i],
  ['ref', /ks_ref|url param|custom/i],
  ['country', /country/i],
];

function parseCsv(text: string): string[][] {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const d = [',', ';', '\t'].map((x) => [x, first.split(x).length] as const).sort((p, q) => q[1] - p[1])[0][0];
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
async function readSheet(file: File): Promise<string[][]> {
  if (/\.xlsx?$/i.test(file.name)) {
    const url = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
    const X: any = await import(/* @vite-ignore */ url);
    const wb = X.read(await file.arrayBuffer(), { cellDates: true });
    return (X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }) as any[][]).map((r) => r.map(String)).filter((r) => r.some((x) => x.trim()));
  }
  return parseCsv(await file.text());
}
const money = (v: string) => {
  let s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = parseFloat(s); return isFinite(n) ? n : 0;
};
const yes = (v: string) => { const s = String(v ?? '').trim().toLowerCase(); return !!s && !/^(0|false|no|hayır|none|-|one[ _-]?time|n\/a)$/.test(s); };
const toIso = (v: string) => {
  const s = String(v ?? '').trim(); if (!s) return null;
  const t = Date.parse(s.replace(' UTC', 'Z').replace(/^(\d{4}-\d\d-\d\d) /, '$1T'));
  if (isFinite(t)) return new Date(t).toISOString();
  const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])).toISOString() : null;
};
const refOf = (v: string) => { const s = String(v ?? ''); const m = s.match(/ks_ref[=:]\s*"?([\w-]{2,40})/); return m ? m[1] : /^[\w-]{2,40}$/.test(s.trim()) ? s.trim() : ''; };

export async function refreshBadges() {
  const { data: r } = await c.rpc('admin_reminders');
  if (!r) return;
  const set = (id: string, n: number) => {
    const link = document.querySelector(`.adm-nav a[href="#${id}"]`); if (!link) return;
    link.querySelector('.nb')?.remove();
    if (n > 0) link.insertAdjacentHTML('beforeend', `<b class="nb">${n}</b>`);
  };
  set('repApps', r.apps);
  set('reports', r.reports ?? 0);
  set('verify', r.verify ?? 0);
  set('ideas', r.ideas ?? 0);
  set('gumroad', r.rate_sync + r.unmatched + (r.report_due ? 1 : 0) + (r.ping_setup ? 1 : 0));
  return r;
}

async function gumroad() {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.gumroad'))}</h2></div><p class="muted">${esc(a('loading'))}</p>`;
  const [{ data: cfg, error }, r, { data: evs }, users] = await Promise.all([
    c.from('gumroad_config').select('*').eq('id', 1).maybeSingle(), refreshBadges(),
    c.from('rep_sale_events').select('*').order('created_at', { ascending: false }).limit(100), c.rpc('admin_users'),
  ]);
  if (error || !cfg) { main().innerHTML += `<p class="notice err">${esc(errMsg(error ?? { message: 'gumroad_config' }))}</p>`; return; }
  const pingUrl = `${PING_BASE}?k=${cfg.ping_key}`;
  const unsynced = (users.data ?? []).filter((u: any) => u.role === 'rep' && u.rate_synced === false);
  const reminders: string[] = [];
  if (r?.ping_setup) reminders.push(a('gr.rem.ping'));
  if (r?.report_due) reminders.push(a('gr.rem.report'));
  if (r?.rate_sync) reminders.push(a('gr.rem.rate').replace('{n}', r.rate_sync));
  if (r?.unmatched) reminders.push(a('gr.rem.unmatched').replace('{n}', r.unmatched));
  const repSel = (e: any) => `<select data-assign="${e.id}"><option value="">—</option>${repOpts.map(([id, n]) => `<option value="${id}" ${id === e.rep_id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.gumroad'))}</h2></div>
    <p class="notice">${esc(a('gr.intro'))}</p>
    ${reminders.length ? `<div class="card rem"><h3>🔔 ${esc(a('gr.reminders'))}</h3><ul>${reminders.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : `<p class="notice ok">✓ ${esc(a('gr.allGood'))}</p>`}
    <div class="card gcard"><h3>⚡ ${esc(a('gr.auto'))}</h3>
      <p>${cfg.last_ping_at ? `<span class="badge badge-gold">● ${esc(a('gr.live'))}</span> ${esc(a('gr.lastPing'))}: <b>${esc(fmtDate(cfg.last_ping_at))}</b> <span class="muted small">${esc(cfg.last_ping_note ?? '')}</span>` : `<span class="badge badge-accent">${esc(a('gr.notSet'))}</span>`}</p>
      <label class="muted small">${esc(a('gr.pingUrl'))}</label>
      <div class="urlrow"><code>${esc(pingUrl)}</code><button type="button" class="btn btn-sm btn-primary" data-copy="${esc(pingUrl)}">${esc(a('copy'))}</button></div>
      <ol class="steps">${[1, 2, 3, 4].map((i) => `<li>${a('gr.step' + i)}</li>`).join('')}</ol>
      <form class="fwd" data-fwd><label class="muted small">${esc(a('gr.fwd'))}</label>
        <div class="urlrow"><input type="url" name="fwd" placeholder="https://..." value="${esc(cfg.forward_url ?? '')}" pattern="https://.*"><button class="btn btn-sm">${esc(a('save'))}</button></div>
        <p class="muted small">${esc(a('gr.fwdHint'))}</p></form>
      <div class="form-btns"><a class="btn btn-sm" target="_blank" rel="noopener" href="https://app.gumroad.com/settings/advanced">↗ ${esc(a('gr.openGumroad'))}</a>
        <button type="button" class="btn btn-sm btn-ghost" data-refresh>↻ ${esc(a('gr.check'))}</button>
        <button type="button" class="btn btn-sm btn-ghost" data-newkey>${esc(a('gr.newKey'))}</button></div></div>
    <div class="card gcard"><h3>📥 ${esc(a('gr.upload'))}</h3>
      <p class="muted">${esc(a('gr.uploadText'))}</p>
      <label class="drop" id="gr-drop"><input type="file" id="gr-file" accept=".csv,.tsv,.txt,.xlsx,.xls" hidden><span>📄 ${esc(a('gr.drop'))}</span></label>
      <div id="gr-map"></div>
      ${cfg.last_import_at ? `<p class="muted small">${esc(a('gr.lastImport'))}: ${esc(fmtDate(cfg.last_import_at))}</p>` : ''}</div>
    <div class="card gcard"><h3>🔁 ${esc(a('gr.rateTitle'))}</h3>
      ${unsynced.length ? `<p class="muted">${esc(a('gr.rateText'))}</p><table class="mini full">${unsynced.map((u: any) => `<tr><td><b>${esc(u.display_name || u.username)}</b><br><span class="muted small">${esc(u.gumroad_email || u.email || '')}</span></td>
        <td>${esc(a('lvl.' + u.rep_level))}</td><td><b>%${u.commission_rate}</b></td><td><button type="button" class="btn btn-sm btn-primary" data-synced="${u.id}">✓ ${esc(a('gr.synced'))}</button></td></tr>`).join('')}</table>
        <p><a class="link" target="_blank" rel="noopener" href="https://app.gumroad.com/affiliates">↗ Gumroad > Affiliates</a></p>` : `<p class="muted">${esc(a('gr.rateNone'))}</p>`}</div>
    <div class="card gcard"><h3>🧾 ${esc(a('gr.events'))}</h3><p class="muted small">${esc(a('gr.eventsText'))}</p>
      ${(evs ?? []).length ? `<div class="tscroll"><table class="mini full"><tr><th>${esc(a('gr.when'))}</th><th>${esc(a('f.product'))}</th><th>$</th><th>${esc(a('f.commission'))}</th><th>${esc(a('gr.affiliate'))}</th><th>${esc(a('nav.reps'))}</th><th></th></tr>
        ${(evs ?? []).map((e: any) => `<tr class="${e.kind === 'refund' ? 'refund' : ''}"><td>${esc(fmtDate(e.sold_at ?? e.created_at))}</td><td>${esc(e.product ?? '')}${e.is_sub ? ' <span class="badge">Gold</span>' : ''}</td>
          <td>${e.kind === 'refund' ? '−' : ''}${e.revenue}</td><td>${e.commission}</td><td class="small">${esc(e.affiliate ?? e.ref ?? '')}</td><td>${repSel(e)}</td>
          <td class="muted small">${esc(e.source === 'ping' ? '⚡' : '📥')} ${esc(e.kind === 'refund' ? a('gr.refund') : '')}</td></tr>`).join('')}</table></div>` : `<p class="muted">${esc(a('gr.noEvents'))}</p>`}</div>`;

  main().querySelector('[data-refresh]')!.addEventListener('click', gumroad);
  main().querySelector<HTMLFormElement>('[data-fwd]')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = ((e.target as HTMLFormElement).elements.namedItem('fwd') as HTMLInputElement).value.trim() || null;
    if (v && v.startsWith(PING_BASE)) return toast(a('gr.fwdSelf'), 'err');
    const { error } = await c.from('gumroad_config').update({ forward_url: v }).eq('id', 1);
    if (error) return toast(errMsg(error), 'err'); toast(a('saved'));
  });
  main().querySelector('[data-newkey]')!.addEventListener('click', async () => {
    if (!confirm(a('gr.newKeyConfirm'))) return;
    const { error } = await c.rpc('gumroad_new_key'); if (error) return toast(errMsg(error), 'err');
    toast(a('saved')); gumroad();
  });
  main().querySelectorAll<HTMLButtonElement>('[data-synced]').forEach((b) => b.addEventListener('click', async () => {
    const { error } = await c.from('profiles').update({ rate_synced: true }).eq('id', b.dataset.synced!);
    if (error) return toast(errMsg(error), 'err'); toast(a('saved')); gumroad();
  }));
  main().querySelectorAll<HTMLSelectElement>('[data-assign]').forEach((s) => s.addEventListener('change', async () => {
    const { error } = await c.from('rep_sale_events').update({ rep_id: s.value || null, matched_by: s.value ? 'admin' : null }).eq('id', s.dataset.assign!);
    if (error) return toast(errMsg(error), 'err'); toast(a('saved')); refreshBadges();
  }));

  // Rapor yükleme
  const drop = main().querySelector<HTMLLabelElement>('#gr-drop')!;
  const input = main().querySelector<HTMLInputElement>('#gr-file')!;
  const handle = async (file?: File | null) => {
    if (!file) return;
    const box = main().querySelector('#gr-map')!;
    box.innerHTML = `<p class="muted">${esc(a('loading'))}</p>`;
    let rows: string[][];
    try { rows = await readSheet(file); } catch (err) { box.innerHTML = `<p class="notice err">${esc(String(err))}</p>`; return; }
    if (rows.length < 2) { box.innerHTML = `<p class="notice err">${esc(a('gr.emptyFile'))}</p>`; return; }
    const head = rows[0].map((h) => h.trim()); const body = rows.slice(1);
    const used = new Set<number>(); const map: Partial<Record<ColKey, number>> = {};
    for (const [k, re] of COLS) {
      const i = head.findIndex((h, j) => !used.has(j) && re.test(h) && !(k === 'affiliate' && /(commission|credit|amount|earn|cut|fee)/i.test(h)));
      if (i >= 0) { map[k] = i; used.add(i); }
    }
    const opt = (k: ColKey) => `<select data-col="${k}"><option value="-1">—</option>${head.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select>`;
    box.innerHTML = `<p><b>${esc(file.name)}</b> · ${body.length} ${esc(a('gr.rows'))}</p>
      <details ${map.sale_id === undefined ? 'open' : ''}><summary>${esc(a('gr.mapping'))}</summary><div class="mapgrid">${COLS.map(([k]) => `<label>${esc(a('gr.col.' + k))}${opt(k)}</label>`).join('')}</div></details>
      <div id="gr-prev"></div><div class="form-btns"><button type="button" class="btn btn-primary" id="gr-go">📥 ${esc(a('gr.import'))}</button></div><div id="gr-res"></div>`;
    const build = () => {
      const m: Record<string, number> = {};
      box.querySelectorAll<HTMLSelectElement>('[data-col]').forEach((s) => (m[s.dataset.col!] = Number(s.value)));
      const g = (r: string[], k: string) => (m[k] >= 0 ? r[m[k]] ?? '' : '');
      return body.map((r) => ({
        sale_id: g(r, 'sale_id').trim(), date: toIso(g(r, 'date')), product: g(r, 'product'), price: money(g(r, 'price')),
        commission: money(g(r, 'commission')), affiliate: g(r, 'affiliate').trim().toLowerCase(), ref: refOf(g(r, 'ref')),
        is_sub: m.is_sub >= 0 && yes(g(r, 'is_sub')), renewal: m.renewal >= 0 && yes(g(r, 'renewal')), refunded: m.refunded >= 0 && yes(g(r, 'refunded')),
        country: g(r, 'country'), email: g(r, 'email').trim().toLowerCase(), permalink: g(r, 'permalink').trim(), license_key: g(r, 'license_key').trim(),
      })).filter((x) => x.sale_id);
    };
    const preview = () => {
      const data = build();
      const withAff = data.filter((x) => x.affiliate || x.ref).length;
      box.querySelector('#gr-prev')!.innerHTML = !data.length ? `<p class="notice err">${esc(a('gr.noId'))}</p>` :
        `<p class="muted small">${esc(a('gr.summary').replace('{n}', String(data.length)).replace('{a}', String(withAff)))}</p>
        <div class="tscroll"><table class="mini full"><tr><th>ID</th><th>${esc(a('gr.when'))}</th><th>${esc(a('f.product'))}</th><th>$</th><th>${esc(a('gr.affiliate'))}</th><th>${esc(a('f.commission'))}</th></tr>
        ${data.slice(0, 5).map((x) => `<tr><td><code>${esc(x.sale_id.slice(0, 12))}</code></td><td>${esc(x.date ? fmtDate(x.date) : '?')}</td><td>${esc(x.product)}</td><td>${x.price}</td><td>${esc(x.affiliate || x.ref)}</td><td>${x.commission}</td></tr>`).join('')}</table></div>`;
    };
    box.querySelectorAll('[data-col]').forEach((s) => s.addEventListener('change', preview));
    preview();
    box.querySelector('#gr-go')!.addEventListener('click', async (ev) => {
      const data = build(); if (!data.length) return;
      const btn = ev.currentTarget as HTMLButtonElement; btn.disabled = true;
      const tot = { inserted: 0, duplicates: 0, matched: 0, unmatched_affiliate: 0 };
      for (let i = 0; i < data.length; i += 500) {
        const { data: res, error } = await c.rpc('gumroad_import', { rows: data.slice(i, i + 500) });
        if (error) { btn.disabled = false; return toast(errMsg(error), 'err'); }
        for (const k of Object.keys(tot) as (keyof typeof tot)[]) tot[k] += Number(res?.[k] ?? 0);
        await c.rpc('gumroad_import_purchases', { rows: data.slice(i, i + 500) });
      }
      box.querySelector('#gr-res')!.innerHTML = `<p class="notice ok">✓ ${esc(a('gr.done').replace('{i}', String(tot.inserted)).replace('{m}', String(tot.matched)).replace('{d}', String(tot.duplicates)))}
        ${tot.unmatched_affiliate ? `<br>⚠ ${esc(a('gr.rem.unmatched').replace('{n}', String(tot.unmatched_affiliate)))}` : ''}</p>`;
      toast(a('saved')); setTimeout(gumroad, 2500);
    });
  };
  input.addEventListener('change', () => handle(input.files?.[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer?.files?.[0]); });
}


// ─── Gold: gizli kodlar ve üyeler ─────────────────────────────────────────
async function goldPage() {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.gold'))}</h2></div><p class="muted">${esc(a('loading'))}</p>`;
  const [priv, pub, feat, prods, users] = await Promise.all([
    c.from('private_settings').select('value').eq('key', 'gold').maybeSingle(),
    c.from('site_settings').select('value').eq('key', 'gold').maybeSingle(),
    c.from('site_settings').select('value').eq('key', 'features').maybeSingle(),
    c.from('products').select('slug,title,price,currency,gold_included,gumroad_url').order('sort'),
    c.rpc('admin_users')]);
  const err = priv.error || pub.error || prods.error;
  if (err) { main().innerHTML += `<p class="notice err">${esc(errMsg(err))}</p>`; return; }
  const v: any = priv.data?.value ?? {};
  const g: any = pub.data?.value ?? {};
  const fe: any = feat.data?.value ?? {};
  const products: any[] = prods.data ?? [];
  const members = (users.data ?? []).filter((u: any) => u.gold_until && new Date(u.gold_until) > new Date());
  const todo: string[] = Array.isArray(v.todo) ? v.todo : [];
  const on = fe.gold !== false && g.enabled !== false && !!g.gumroad_url;
  const pageFields: Field[] = [{ k: 'title', type: 'i18n' }, { k: 'text', type: 'i18n' }, { k: 'benefits', type: 'i18nArea', label: a('f.benefits') }];
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.gold'))}</h2><div class="sec-act">
      <span class="badge ${on ? 'badge-gold' : 'badge-accent'}">${esc(a(on ? 'gold.isOn' : 'gold.isOff'))}</span>
      ${g.gumroad_url ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="${esc(href(`${L}/gold/`))}">↗ ${esc(a('view'))}</a>` : ''}</div></div>
    ${todo.length ? `<div class="card gcard gtodo"><h3>⚠ ${esc(a('gold.todoTitle'))}</h3><p class="small">${esc(a('gold.todoHelp'))}</p><ul>${todo.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <div class="form-btns"><a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="https://gumroad.com/products">↗ Gumroad > Products</a>
      <a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="https://gumroad.com/checkout/discounts">↗ Gumroad > Discounts</a>
      <button type="button" class="btn btn-sm btn-primary" data-todo-done>✓ ${esc(a('gold.todoDone'))}</button></div></div>` : ''}
    <form class="card gcard adm-form" id="gold-all">
      <h3>1. ${esc(a('gold.sStatus'))}</h3>
      <label class="check sw"><input type="checkbox" name="enabled" ${on ? 'checked' : ''}> <span>${esc(a('gold.enabled'))}</span></label>
      <h3>2. ${esc(a('gold.sPrice'))}</h3>
      <div class="form-grid">
        <div class="field full"><label>${esc(a('f.gold_gumroad_url'))}</label><input type="url" name="gumroad_url" value="${esc(g.gumroad_url ?? '')}"></div>
        <div class="field"><label>${esc(a('f.monthly_price'))}</label><input name="monthly_price" value="${esc(g.monthly_price ?? '')}"></div>
        <div class="field"><label>${esc(a('f.yearly_price'))}</label><input name="yearly_price" value="${esc(g.yearly_price ?? '')}"></div>
      </div>
      <h3>3. ${esc(a('gold.sProducts'))}</h3>
      <p class="muted small">${esc(a('gold.productsHint'))}</p>
      <div class="pick">${products.map((p) => `<label class="check"><input type="checkbox" name="inc" value="${esc(p.slug)}" ${p.gold_included ? 'checked' : ''}> ${esc(tl(p.title))} <span class="muted small">${Number(p.price) ? `${p.price} ${p.currency}` : a('gold.freeProduct')}</span></label>`).join('')}</div>
      <h3>4. ${esc(a('gold.codes'))}</h3>
      <div class="form-grid">
        <div class="field"><label>${esc(a('gold.free'))}</label><input name="free_code" value="${esc(v.free_code ?? '')}" pattern="[A-Za-z0-9_-]*"></div>
        <div class="field"><label>${esc(a('gold.discount'))}</label><input name="discount_code" value="${esc(v.discount_code ?? '')}" pattern="[A-Za-z0-9_-]*"></div>
        <div class="field"><label>${esc(a('gold.percent'))}</label><input name="discount_percent" type="number" min="0" max="100" value="${esc(v.discount_percent ?? 0)}"></div>
      </div>
      <p class="muted small">${esc(a('gold.codesHint'))}</p>
      <h3>5. ${esc(a('gold.sPage'))}</h3>
      <div class="form-grid">${pageFields.map((f) => fieldHtml(f, g[f.k])).join('')}</div>
      <div class="form-btns"><button class="btn btn-primary" type="submit">${esc(a('save'))}</button></div>
      <p class="muted small">${a('gold.syncNote')}</p>
    </form>
    <div class="card gcard"><h3>★ ${esc(a('gold.members'))} (${members.length})</h3>
      ${members.length ? `<table class="mini full">${members.map((u: any) => `<tr><td><b>${esc(u.display_name || u.username)}</b> <span class="muted small">@${esc(u.username)} · ${esc(u.email ?? '')}</span></td><td>${esc(fmtDate(u.gold_until))}</td></tr>`).join('')}</table>`
        : `<p class="muted">${esc(a('empty'))}</p>`}
      <p class="muted small">${esc(a('gold.manual'))}</p></div>`;

  main().querySelector('[data-todo-done]')?.addEventListener('click', async () => {
    const { error } = await c.from('private_settings').upsert({ key: 'gold', value: { ...v, todo: [] } });
    if (error) return toast(errMsg(error), 'err'); toast(a('saved')); goldPage();
  });

  const form = main().querySelector<HTMLFormElement>('#gold-all')!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const s = (k: string) => String(fd.get(k) ?? '').trim();
    const enabled = (form.elements.namedItem('enabled') as HTMLInputElement).checked;
    const gNew: any = { ...g, enabled, gumroad_url: s('gumroad_url'), monthly_price: s('monthly_price'), yearly_price: s('yearly_price') };
    for (const f of pageFields) gNew[f.k] = readField(form, f);
    const inc = new Set(fd.getAll('inc').map(String));
    const vNew: any = { ...v, free_code: s('free_code'), discount_code: s('discount_code'), discount_percent: Number(s('discount_percent') || 0) };
    if (enabled && !gNew.gumroad_url) return toast(a('gold.needUrl'), 'err');

    // Gumroad'da elle yapılması gerekenler
    const t: string[] = [...todo];
    const add = (x: string) => { if (!t.includes(x)) t.push(x); };
    if (gNew.monthly_price !== (g.monthly_price ?? '') && gNew.monthly_price) add(a('gold.tPrice').replace('{p}', gNew.monthly_price));
    if (gNew.yearly_price !== (g.yearly_price ?? '') && gNew.yearly_price) add(a('gold.tYearly').replace('{p}', gNew.yearly_price));
    const changed = products.filter((p) => !!p.gold_included !== inc.has(p.slug));
    if (changed.length) {
      const names = products.filter((p) => inc.has(p.slug) && Number(p.price) > 0).map((p) => tl(p.title)).join(', ') || '–';
      add(a('gold.tFree').replace('{c}', vNew.free_code || '?').replace('{list}', names));
      add(a('gold.tDisc').replace('{c}', vNew.discount_code || '?'));
    }
    if (vNew.discount_percent !== Number(v.discount_percent ?? 0)) add(a('gold.tPercent').replace('{c}', vNew.discount_code || '?').replace('{n}', String(vNew.discount_percent)));
    if (vNew.free_code !== (v.free_code ?? '') && vNew.free_code) add(a('gold.tCode').replace('{c}', vNew.free_code));
    if (vNew.discount_code !== (v.discount_code ?? '') && vNew.discount_code) add(a('gold.tCode').replace('{c}', vNew.discount_code));
    vNew.todo = t;

    const ops: PromiseLike<any>[] = [
      c.from('site_settings').upsert({ key: 'gold', value: gNew }),
      c.from('site_settings').upsert({ key: 'features', value: { ...fe, gold: enabled, token_cashout: false } }),
      c.from('private_settings').upsert({ key: 'gold', value: vNew }),
      ...changed.map((p) => c.from('products').update({ gold_included: inc.has(p.slug) }).eq('slug', p.slug)),
    ];
    const res = await Promise.all(ops);
    const bad = res.find((r) => r.error);
    if (bad) return toast(errMsg(bad.error), 'err');
    localStorage.removeItem('ks_site');
    toast(a('saved')); goldPage();
  });
}

// ─── Moderasyon: şikayetler ──────────────────────────────────────────────
async function reportsPage(st = 'open') {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.reports'))}</h2></div><p class="muted">${esc(a('loading'))}</p>`;
  const [{ data, error }, { data: cs }] = await Promise.all([c.rpc('admin_reports', { st }), c.rpc('community_stats')]);
  if (error) { main().innerHTML += `<p class="notice err">${esc(errMsg(error))}</p>`; return; }
  const base = href(`${L}/`);
  const link = (r: any) => r.target_kind === 'post' ? `${base}community/#${r.target_id}` : r.target_kind === 'group' ? '' : '';
  const statBox = cs ? `<div class="stat-row">${[['posts', '📝'], ['posts_7d', '🗓️'], ['comments', '💬'], ['messages_7d', '✉️'], ['groups', '🫂'], ['meet', '💞'], ['friendships', '🤝'], ['gifts', '🎁']]
    .map(([k, ic]) => `<div class="card stat"><span class="muted small">${ic} ${esc(a('cs.' + k))}</span><b>${esc(String((cs as any)[k] ?? 0))}</b></div>`).join('')}</div>` : '';
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.reports'))}</h2>
    <select id="rst">${['open', 'resolved', 'dismissed', 'all'].map((x) => `<option value="${x}" ${x === st ? 'selected' : ''}>${esc(a('rp.st.' + x))}</option>`).join('')}</select></div>
    <p class="muted">${esc(a('hint.reports'))}</p>${statBox}
    <div class="rlist">${(data ?? []).map((r: any) => `<div class="card rcard" data-r="${r.id}">
      <div class="row"><b>${esc(a('rp.kind.' + r.target_kind))}</b> · <span class="badge badge-accent">${esc(a('rp.reason.' + r.reason))}</span>
        <span class="muted small">${esc(fmtDate(r.created_at))} · ${esc(a('rp.by'))} @${esc(r.reporter_name ?? '?')}</span>
        ${r.status !== 'open' ? `<span class="badge">${esc(a('rp.st.' + r.status))}</span>` : ''}</div>
      <p>${esc(a('rp.target'))}: ${r.target_name ? `<a href="${esc(base)}u/?n=${encodeURIComponent(r.target_name)}" target="_blank">@${esc(r.target_name)}</a>` : '—'}
        ${r.target_blocked ? ` <span class="badge badge-accent">${esc(a('rp.blocked'))}</span>` : ''}${r.open_count > 1 ? ` <span class="badge badge-accent">${esc(a('rp.openCount').replace('{n}', r.open_count))}</span>` : ''}</p>
      ${r.content != null ? `<blockquote class="rq">${esc(r.content)}</blockquote>` : r.target_kind !== 'user' ? `<p class="muted small">${esc(a('rp.gone'))}</p>` : ''}
      ${r.content_hidden ? `<p class="small">🙈 ${esc(a('rp.hidden'))}</p>` : ''}
      ${r.details ? `<p class="small">💬 ${esc(r.details)}</p>` : ''}${r.admin_note ? `<p class="small muted">📝 ${esc(r.admin_note)}</p>` : ''}
      ${link(r) ? `<a class="small" target="_blank" href="${esc(link(r))}">${esc(a('rp.open'))} ↗</a>` : ''}
      ${['chat', 'message'].includes(r.target_kind) ? `<details class="rctx" data-ctx="${r.id}"><summary class="small">💬 ${esc(a('rp.ctx'))}</summary><div class="small muted">${esc(a('loading'))}</div></details>` : ''}
      <div class="form-btns">
        ${['post', 'comment', 'group'].includes(r.target_kind) && r.content != null ? `<button class="btn btn-sm btn-ghost" data-a="${r.content_hidden ? 'unhide' : 'hide'}">${esc(a(r.content_hidden ? 'rp.unhide' : 'rp.hide'))}</button>` : ''}
        ${r.target_kind === 'user' ? `<button class="btn btn-sm btn-ghost" data-a="hide">${esc(a('rp.clearProfile'))}</button>` : ''}
        ${r.target_kind !== 'user' && r.content != null ? `<button class="btn btn-sm btn-ghost" data-a="delete">🗑 ${esc(a('rp.delete'))}</button>` : ''}
        ${r.target_user ? `<button class="btn btn-sm ${r.target_blocked ? 'btn-ghost' : 'btn-primary'}" data-a="${r.target_blocked ? 'unblock' : 'block'}">${esc(a(r.target_blocked ? 'rp.unblock' : 'rp.block'))}</button>` : ''}
        ${r.status === 'open' ? `<button class="btn btn-sm btn-ghost" data-a="dismiss">✓ ${esc(a('rp.dismiss'))}</button>` : ''}
      </div></div>`).join('') || `<p class="notice ok">${esc(a('rp.none'))}</p>`}</div>`;
  (document.getElementById('rst') as HTMLSelectElement).addEventListener('change', (e) => reportsPage((e.target as HTMLSelectElement).value));
  main().querySelectorAll<HTMLDetailsElement>('details[data-ctx]').forEach((dt) => dt.addEventListener('toggle', async () => {
    if (!dt.open || dt.dataset.done) return; dt.dataset.done = '1';
    const { data: rows, error: e2 } = await c.rpc('admin_chat_context', { report: dt.dataset.ctx });
    const box = dt.querySelector('div')!;
    if (e2) { box.textContent = errMsg(e2); return; }
    box.classList.remove('muted');
    box.innerHTML = ((rows ?? []) as any[]).map((m) => `<div class="${m.reported ? 'rq' : ''}"><span class="muted">${esc(new Date(m.created_at).toLocaleTimeString(L, { hour: '2-digit', minute: '2-digit' }))}</span> <b>@${esc(m.username ?? '?')}</b> ${esc(m.body)}</div>`).join('')
      + `<p class="muted">${esc(a('rp.ctxKeep'))}</p>`;
  }));
  main().querySelector('.rlist')!.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'); if (!b) return;
    const act = b.dataset.a!;
    if (['delete', 'block'].includes(act) && !confirm(a('rp.confirm.' + act))) return;
    const id = b.closest<HTMLElement>('[data-r]')!.dataset.r!;
    const { error } = await c.rpc('moderate', { report: id, act, note: null });
    if (error) return toast(errMsg(error), 'err');
    toast(a('saved')); refreshBadges(); reportsPage(st);
  });
}


// ─── Büyüme: istatistikler, duyuru, davet ve asistan ayarları ──────────────
async function growthPage() {
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.growth'))}</h2></div><p class="muted">${esc(a('loading'))}</p>`;
  const [{ data: s, error }, { data: inv }, { data: ai }] = await Promise.all([
    c.rpc('growth_stats'), c.from('site_settings').select('value').eq('key', 'invite').maybeSingle(), c.from('site_settings').select('value').eq('key', 'ai').maybeSingle()]);
  if (error) { main().innerHTML += `<p class="notice err">${esc(errMsg(error))}</p>`; return; }
  const iv = inv?.value ?? { enabled: true, gold_days: 7 }; const av = ai?.value ?? { enabled: true, daily_limit: 30 };
  const bars = (rows: any[], key: 'n' | 'r') => { const max = Math.max(1, ...rows.map((x) => Number(x[key]))); return rows.length ? rows.map((x) => `<div class="vbar" title="${esc(x.d)}: ${x[key]}"><span style="height:${(Number(x[key]) / max) * 100}%"></span><small>${esc(String(x.d).slice(5))}</small></div>`).join('') : `<p class="muted">${esc(a('st.none'))}</p>`; };
  main().innerHTML = `<div class="sec-head"><h2>${esc(a('nav.growth'))}</h2></div>
    <div class="stats">${[['st.users', s.users], ['st.users7', s.users_7d], ['gr.verified', s.verified], ['gr.sales30', s.sales_30d],
      ['gr.revenue30', '$' + Number(s.revenue_30d).toFixed(2)], ['gr.newsletter', s.newsletter], ['gr.invites', s.invites], ['gr.ideas', s.ideas],
      ['gr.blogViews', s.blog_views], ['gr.ai7', s.ai_7d]].map(([k, v]) => statCard(a(k), v)).join('')}</div>
    <div class="dash-grid"><div class="card"><h3>${esc(a('gr.signups'))}</h3><div class="bars">${bars(s.signups_daily, 'n')}</div></div>
      <div class="card"><h3>${esc(a('gr.salesDaily'))}</h3><div class="bars">${bars(s.sales_daily, 'n')}</div></div></div>
    <form class="card" data-bc style="margin-top:1rem"><h3>📣 ${esc(a('gr.broadcast'))}</h3><p class="muted small">${esc(a('gr.broadcastHint'))}</p>
      <div class="field"><label>${esc(a('gr.message'))}</label><textarea name="m" maxlength="300" required></textarea></div>
      <div class="field"><label>${esc(a('gr.link'))}</label><input name="l" type="url" placeholder="https://"></div>
      <button class="btn btn-primary btn-sm">${esc(a('gr.send'))}</button></form>
    <form class="card" data-cfg style="margin-top:1rem"><h3>⚙️ ${esc(a('gr.settings'))}</h3>
      <label class="check sw"><input type="checkbox" name="ie" ${iv.enabled !== false ? 'checked' : ''}> <span>${esc(a('gr.inviteOn'))}</span></label>
      <div class="field"><label>${esc(a('gr.inviteDays'))}</label><input type="number" name="id" min="0" max="90" value="${Number(iv.gold_days ?? 7)}"></div>
      <label class="check sw"><input type="checkbox" name="ae" ${av.enabled !== false ? 'checked' : ''}> <span>${esc(a('gr.aiOn'))}</span></label>
      <div class="field"><label>${esc(a('gr.aiLimit'))}</label><input type="number" name="al" min="1" max="500" value="${Number(av.daily_limit ?? 30)}"></div>
      <p class="muted small">${esc(a('gr.aiHint'))}</p>
      <button class="btn btn-primary btn-sm">${esc(a('save'))}</button></form>`;
  main().querySelector<HTMLFormElement>('[data-bc]')!.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target as HTMLFormElement;
    if (!confirm(a('gr.confirm'))) return;
    const { data, error } = await c.rpc('broadcast', { msg: (f.m as any).value.trim(), link: (f.l as any).value.trim() || null });
    if (error) return toast(errMsg(error), 'err');
    toast(a('gr.sent').replace('{n}', String(data))); f.reset();
  });
  main().querySelector<HTMLFormElement>('[data-cfg]')!.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target as HTMLFormElement; const g = (n: string) => f.elements.namedItem(n) as HTMLInputElement;
    const r1 = await c.from('site_settings').upsert({ key: 'invite', value: { enabled: g('ie').checked, gold_days: Number(g('id').value) || 0 } });
    const r2 = await c.from('site_settings').upsert({ key: 'ai', value: { ...av, enabled: g('ae').checked, daily_limit: Number(g('al').value) || 30 } });
    const err = r1.error || r2.error; err ? toast(errMsg(err), 'err') : toast(a('saved'));
  });
}

// ─── Yönlendirme ──────────────────────────────────────────────────────────
const routes: Record<string, () => void> = {
  dashboard, settings, stats: statsPage, translations, audit, soon, gumroad, gold: goldPage, reports: () => reportsPage(), growth: growthPage,
  ...Object.fromEntries(Object.keys(entities).map((k) => [k, () => crud(entities[k]())])),
};

async function loadOptions() {
  const [p, cat] = await Promise.all([
    c.from('products').select('slug,title').order('sort'),
    c.from('categories').select('slug,name,icon').order('sort'),
  ]);
  productOpts = (p.data ?? []).map((r: any) => [r.slug, tl(r.title)]);
  const u = await c.rpc('admin_users');
  repOpts = (u.data ?? []).filter((r: any) => r.role === 'rep' || (r.role === 'admin' && r.ref_code)).map((r: any) => [r.id, `${r.display_name || r.username} (@${r.username})`]);
  categoryOpts = cat.error || !(cat.data ?? []).length
    ? ['desktop', 'mobile', 'game', 'web', 'other'].map((s) => [s, s])
    : (cat.data ?? []).map((r: any) => [r.slug, `${r.icon} ${tl(r.name)}`]);
}

function route() {
  const id = location.hash.slice(1) || 'dashboard';
  const fn = routes[id] ?? dashboard;
  document.querySelectorAll<HTMLAnchorElement>('.adm-nav a').forEach((x) => x.setAttribute('aria-current', String(x.getAttribute('href') === '#' + id)));
  document.querySelector('.adm')?.classList.remove('nav-open');
  fn();
  window.scrollTo({ top: 0 });
}

export async function startAdmin(client: SupabaseClient) {
  c = client;
  await loadOptions();
  addEventListener('hashchange', route);
  route();
  refreshBadges();
}
