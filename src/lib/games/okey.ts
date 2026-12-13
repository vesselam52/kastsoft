// Okey: 106 taş, gösterge, okey (joker), sahte okey, seri/çift bitirme. Taşlar sunucuda karılır ve dağıtılır.
import { t, esc } from '../lang';
import { gameErr, sleep, type Ctx, type Engine } from './core';

export interface OS { phase: 'draw' | 'discard'; discards: string[][]; indicator: string; deck_count: number; first: number; result?: string; winner?: number; how?: string; drew?: string }
const COLORS = ['r', 'y', 'b', 'k'];
const col = (x: string) => x[0];
const num = (x: string) => Number(x.slice(1));
export const okeyOf = (ind: string) => col(ind) + (num(ind) === 13 ? 1 : num(ind) + 1);

// ─── Bitirme kontrolü ────────────────────────────────────────────────────
type Cnt = number[][]; // [renk][sayı 1..13]
function prep(tiles: string[], okey: string): { c: Cnt; w: number } {
  const c: Cnt = COLORS.map(() => Array(15).fill(0)); let w = 0;
  for (const x of tiles) {
    if (x === okey) { w++; continue; }
    const real = x === 'j' ? okey : x;
    c[COLORS.indexOf(col(real))][num(real)]++;
  }
  return { c, w };
}
function pairsOk(tiles: string[], okey: string) {
  const { c, w } = prep(tiles, okey);
  let singles = 0; for (const row of c) for (const v of row) singles += v % 2;
  return singles <= w && (w - singles) % 2 === 0;
}
function meldsOk(c: Cnt, w: number, memo = new Map<string, boolean>()): boolean {
  let ci = -1, n = -1;
  outer: for (let i = 0; i < 4; i++) for (let k = 1; k <= 13; k++) if (c[i][k] > 0) { ci = i; n = k; break outer; }
  if (ci < 0) return w === 0 || w >= 3;
  const key = c.map((r) => r.join('')).join('|') + ':' + w;
  if (memo.has(key)) return memo.get(key)!;
  let ok = false;
  c[ci][n]--;
  // 1) Aynı sayı, farklı renk (3-4)
  const others = [0, 1, 2, 3].filter((i) => i !== ci && c[i][n] > 0);
  for (let mask = 0; mask < 1 << others.length && !ok; mask++) {
    const use = others.filter((_, b) => mask & (1 << b));
    for (const size of [3, 4]) {
      const need = size - 1 - use.length;
      if (need < 0 || need > w || use.length + 1 + need > 4) continue;
      use.forEach((i) => c[i][n]--);
      if (meldsOk(c, w - need, memo)) ok = true;
      use.forEach((i) => c[i][n]++);
      if (ok) break;
    }
  }
  // 2) Aynı renk ardışık (n en küçük; önünde joker olabilir). 13'ten sonra 1 gelebilir.
  for (let pre = 0; pre <= Math.min(w, n - 1) && !ok; pre++) {
    const used: number[] = []; let wl = w - pre;
    if (pre + 1 >= 3 && meldsOk(c, wl, memo)) { ok = true; break; }
    for (let k = n + 1; k <= 14 && !ok; k++) {
      const real = k === 14 ? 1 : k;
      if (c[ci][real] > 0 && !(k === 14 && real === n)) { c[ci][real]--; used.push(real); }
      else if (wl > 0) { wl--; used.push(-1); }
      else break;
      if (pre + 1 + used.length >= 3 && meldsOk(c, wl, memo)) ok = true;
    }
    used.forEach((r) => { if (r > 0) c[ci][r]++; });
  }
  // 3) n = 1 ise 12-13-1 gibi sonda kullan
  if (!ok && n === 1) {
    for (let len = 3; len <= 13 && !ok; len++) {
      const used: number[] = []; let wl = w; let fail = false;
      for (let k = 14 - len + 1; k <= 13; k++) {
        if (c[ci][k] > 0) { c[ci][k]--; used.push(k); } else if (wl > 0) { wl--; used.push(-1); } else { fail = true; break; }
      }
      if (!fail && meldsOk(c, wl, memo)) ok = true;
      used.forEach((r) => { if (r > 0) c[ci][r]++; });
    }
  }
  c[ci][n]++;
  memo.set(key, ok);
  return ok;
}
/** 14 taş bitmiş el mi? 'seri' | 'cift' | '' */
export function handDone(tiles: string[], okey: string): string {
  if (tiles.length !== 14) return '';
  if (pairsOk(tiles, okey)) return 'cift';
  const { c, w } = prep(tiles, okey);
  return meldsOk(c, w) ? 'seri' : '';
}

// ─── Bot yardımcıları ────────────────────────────────────────────────────
function useful(x: string, hand: string[], okey: string): number {
  if (x === okey) return 100;
  const r = x === 'j' ? okey : x;
  let u = 0;
  for (const y of hand) {
    if (y === x) { u += 1; continue; }
    if (y === okey) continue;
    const q = y === 'j' ? okey : y;
    if (col(q) === col(r)) { const d = Math.abs(num(q) - num(r)); if (d === 1 || d === 12) u += 3; else if (d === 2 || d === 11) u += 1.5; }
    else if (num(q) === num(r)) u += 2.5;
  }
  return u;
}

// ─── Hamleler ────────────────────────────────────────────────────────────
async function discard(ctx: Ctx, s: OS, seat: number, tile: string, finish = false) {
  const hand = ctx.hands[seat] ?? [];
  const okey = okeyOf(s.indicator);
  const n: OS = { ...s, discards: s.discards.map((d, i) => (i === seat ? [...d, tile] : [...d])), phase: 'draw' };
  const next = (seat + 1) % 4;
  if (finish) {
    const rest = [...hand]; rest.splice(rest.indexOf(tile), 1);
    const how = handDone(rest, okey);
    if (!how) { ctx.toast(t('gm.ok.notDone'), 'err'); return false; }
    const big = how === 'cift' || tile === okey;
    n.result = 'win'; n.winner = seat; n.how = tile === okey ? 'okey' : how;
    return ctx.move(n, next, [tile], [0, 1, 2, 3].map((i) => ({ seat: i, result: i === seat ? 'win' : 'loss', points: i === seat ? (big ? 20 : 10) : 0 })));
  }
  if (s.deck_count <= 0) {
    n.result = 'draw';
    return ctx.move(n, next, [tile], [0, 1, 2, 3].map((i) => ({ seat: i, result: 'draw' as const, points: 0 })));
  }
  return ctx.move(n, next, [tile]);
}

// ─── Istaka sırası (yerel) ───────────────────────────────────────────────
const orderKey = (room: string, seat: number) => `okey_${room}_${seat}`;
function arrange(room: string, seat: number, hand: string[]): string[] {
  let saved: string[] = [];
  try { saved = JSON.parse(localStorage.getItem(orderKey(room, seat)) || '[]'); } catch { /* yok */ }
  const left = [...hand]; const out: string[] = [];
  for (const x of saved) { const i = left.indexOf(x); if (i >= 0) { out.push(x); left.splice(i, 1); } }
  return [...out, ...left];
}
const save = (room: string, seat: number, order: string[]) => localStorage.setItem(orderKey(room, seat), JSON.stringify(order));
const sortSeri = (h: string[], okey: string) => [...h].sort((a, b) => (a === okey ? 1 : 0) - (b === okey ? 1 : 0) || (a === 'j' ? 'z' : col(a)).localeCompare(b === 'j' ? 'z' : col(b)) || num(a) - num(b));
const sortCift = (h: string[], okey: string) => [...h].sort((a, b) => (a === okey ? 1 : 0) - (b === okey ? 1 : 0) || (a === 'j' ? 99 : num(a)) - (b === 'j' ? 99 : num(b)) || col(a).localeCompare(col(b)));

const NAMES: Record<string, string> = { r: 'red', y: 'yel', b: 'blu', k: 'blk' };
export const tileHtml = (x: string, okey: string, attrs = '') => x === 'j'
  ? `<button class="tile fake" data-tile="j" ${attrs}><span>☆</span></button>`
  : `<button class="tile ${NAMES[col(x)]} ${x === okey ? 'wild' : ''}" data-tile="${x}" ${attrs}><span>${num(x)}</span>${x === okey ? '<i>★</i>' : '<i>●</i>'}</button>`;

let sel = -1;

export const okey: Engine = {
  init: () => ({ phase: 'discard', discards: [[], [], [], []] }),
  status(ctx) {
    const s = ctx.room.state as OS;
    if (s.result === 'win') return t('gm.ok.won').replace('{n}', ctx.seatName(s.winner!)) + (s.how === 'cift' ? ' · ' + t('gm.ok.cift') : s.how === 'okey' ? ' · ' + t('gm.ok.okeyFinish') : '');
    if (s.result === 'draw') return t('gm.ok.draw');
    return `${t('gm.ok.deck')}: ${s.deck_count}`;
  },
  render(ctx) {
    const s = ctx.room.state as OS;
    const ok = okeyOf(s.indicator);
    const turn = ctx.room.turn; const playing = ctx.room.status === 'playing' && !s.result;
    const myTurn = playing && ctx.controls(turn) && turn === ctx.view && !isBot(ctx, turn);
    const hand = arrange(ctx.room.id, ctx.view, ctx.hands[ctx.view] ?? []);
    if (sel >= hand.length) sel = -1;
    const leftSeat = (ctx.view + 3) % 4;
    const top = (seat: number) => { const d = s.discards[seat] ?? []; return d.length ? d[d.length - 1] : null; };
    const opp = [1, 2, 3].map((r) => {
      const seat = (ctx.view + r) % 4; const tp = top(seat);
      return `<div class="opp r${r} ${turn === seat && playing ? 'turn' : ''}"><small>${esc(ctx.seatName(seat))} · ${ctx.counts[seat] ?? 0} 🀫</small>
        <div class="pile">${tp ? tileHtml(tp, ok, seat === leftSeat && myTurn && s.phase === 'draw' ? 'data-take' : 'disabled') : '<span class="tile empty"></span>'}</div></div>`;
    }).join('');
    const myTop = top(ctx.view);
    const canDraw = myTurn && s.phase === 'draw';
    ctx.el.innerHTML = `<div class="okw"><div class="ctable okey">${opp}
      <div class="center"><div class="ind"><small>${esc(t('gm.ok.indicator'))}</small>${tileHtml(s.indicator, '', 'disabled')}</div>
        <button class="deck ${canDraw ? 'can' : ''}" data-deck ${canDraw && s.deck_count > 0 ? '' : 'disabled'}><b>${s.deck_count}</b><small>${esc(t('gm.ok.draw1'))}</small></button>
        <div class="mypile">${myTop ? tileHtml(myTop, ok, 'disabled') : ''}</div></div></div>
      <div class="rack ${turn === ctx.view && playing ? 'turn' : ''}">${hand.map((x, i) => tileHtml(x, ok, `data-i="${i}"`).replace('class="tile', `class="tile${i === sel ? ' sel' : ''}`)).join('')}</div>
      <div class="ok-act">
        <button class="btn btn-ghost btn-sm" data-sort="seri">${esc(t('gm.ok.sortRun'))}</button>
        <button class="btn btn-ghost btn-sm" data-sort="cift">${esc(t('gm.ok.sortPair'))}</button>
        ${myTurn && s.phase === 'discard' ? `<button class="btn btn-primary btn-sm" data-throw ${sel < 0 ? 'disabled' : ''}>⬇ ${esc(t('gm.ok.throw'))}</button>
          <button class="btn btn-sm btn-gold" data-finish ${sel < 0 ? 'disabled' : ''}>🏁 ${esc(t('gm.ok.finish'))}</button>` : ''}
        ${canDraw ? `<span class="muted small">${esc(t('gm.ok.drawHint'))}</span>` : myTurn ? `<span class="muted small">${esc(t('gm.ok.throwHint'))}</span>` : ''}
      </div></div>`;
    const rerender = () => okey.render(ctx);
    ctx.el.firstElementChild!.addEventListener('click', async (e) => {
      const el = e.target as HTMLElement;
      const ti = el.closest<HTMLElement>('.rack [data-i]');
      try {
        if (ti) {
          const i = Number(ti.dataset.i);
          if (sel === -1) sel = i;
          else if (sel === i) sel = -1;
          else { [hand[sel], hand[i]] = [hand[i], hand[sel]]; save(ctx.room.id, ctx.view, hand); sel = -1; }
          return rerender();
        }
        const so = el.closest<HTMLElement>('[data-sort]');
        if (so) { save(ctx.room.id, ctx.view, so.dataset.sort === 'seri' ? sortSeri(hand, ok) : sortCift(hand, ok)); sel = -1; return rerender(); }
        if (el.closest('[data-deck]') && canDraw) { await ctx.rpc('okey_draw', { src: 'deck' }); return; }
        if (el.closest('[data-take]') && canDraw) { await ctx.rpc('okey_draw', { src: 'discard' }); return; }
        if (el.closest('[data-throw]') && sel >= 0) { const x = hand[sel]; sel = -1; await discard(ctx, s, ctx.view, x); return; }
        if (el.closest('[data-finish]') && sel >= 0) { const x = hand[sel]; if (await discard(ctx, s, ctx.view, x, true)) sel = -1; return; }
      } catch (err) { ctx.toast(gameErr(err), 'err'); }
    });
  },
  async bot(ctx, seat) {
    const s = ctx.room.state as OS;
    if (s.result) return;
    const ok = okeyOf(s.indicator);
    const hand = ctx.hands[seat] ?? [];
    if (s.phase === 'draw') {
      const left = s.discards[(seat + 3) % 4] ?? []; const tp = left[left.length - 1];
      const take = tp && (tp === ok || useful(tp, hand, ok) >= 4);
      if (!take && s.deck_count <= 0) { if (tp) await ctx.rpc('okey_draw', { src: 'discard' }); return; }
      await ctx.rpc('okey_draw', { src: take ? 'discard' : 'deck' });
      return;
    }
    // bitirebiliyor muyum?
    for (const x of [...new Set(hand)]) {
      const rest = [...hand]; rest.splice(rest.indexOf(x), 1);
      if (handDone(rest, ok)) { await sleep(300); await discard(ctx, s, seat, x, true); return; }
    }
    const scored = [...new Set(hand)].filter((x) => x !== ok).map((x) => {
      const rest = [...hand]; rest.splice(rest.indexOf(x), 1);
      return { x, u: useful(x, rest, ok) + (x === 'j' ? 2 : 0) + Math.random() * 0.5 };
    }).sort((a, b) => a.u - b.u);
    await discard(ctx, s, seat, scored[0]?.x ?? hand[0]);
  },
};
const isBot = (ctx: Ctx, seat: number) => { const p = ctx.players.find((x) => x.seat === seat); return !!p && (p.is_bot || p.left_game); };
