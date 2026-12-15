// Okey: 106 taş, gösterge, okey (joker), sahte okey, seri/çift bitirme. Taşlar sunucuda karılır ve dağıtılır.
import { t, esc } from '../lang';
import { gameErr, sleep, type Ctx, type Engine } from './core';
import { enableDrag } from './drag';

export interface OS { phase: 'draw' | 'discard' | 'roundEnd'; round?: number; rounds?: number; totals?: number[]; dealer?: number; last?: { seat: number; how: string; pts: number } | null; discards: string[][]; indicator: string; deck_count: number; first: number; result?: string; winner?: number; how?: string; drew?: string; shown?: number[]; okeyPts?: number; start?: number; parti?: number; wins?: number[]; partiWin?: number | null; partiTotals?: number[] | null }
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
  // Düşme usulü: herkes "start" puanla (varsayılan 20) başlar; eli bitiren dışındakiler düşer.
  // Biri 0'a inince parti biter, en yüksek puanlı partiyi alır. Seçilen parti sayısı dolunca en çok parti alan kazanır.
  const start = s.start ?? 20, partis = s.rounds ?? 1, parti = s.parti ?? 1;
  const endRound = (winner: number | null, how: string, pts: number) => {
    const totals = (s.totals ?? [start, start, start, start]).map((x, i) => (winner === null || i === winner ? x : x - pts));
    n.last = winner === null ? null : { seat: winner, how, pts }; n.partiWin = null; n.partiTotals = null;
    const scores = totals.map((score, seat2) => ({ seat: seat2, score }));
    if (Math.min(...totals) > 0) { n.totals = totals; n.phase = 'roundEnd'; return ctx.move(n, seat, [tile], null, scores); }
    const pw = totals.indexOf(Math.max(...totals));
    const wins = [...(s.wins ?? [0, 0, 0, 0])]; wins[pw]++;
    n.wins = wins; n.partiWin = pw; n.partiTotals = totals; n.totals = totals;
    if (parti >= partis) {
      const top = Math.max(...wins); const tops = wins.filter((x) => x === top).length;
      n.result = tops > 1 ? 'draw' : 'win'; n.winner = wins.indexOf(top); n.how = how;
      const fin = wins.map((x, i) => ({ seat: i, result: (n.result === 'draw' ? (x === top ? 'draw' : 'loss') : i === n.winner ? 'win' : 'loss') as 'win' | 'draw' | 'loss',
        points: i === n.winner && n.result === 'win' ? 10 + top * 5 : 0 }));
      return ctx.move(n, next, [tile], fin, wins.map((score, seat2) => ({ seat: seat2, score })));
    }
    n.totals = [start, start, start, start]; n.parti = parti + 1; n.phase = 'roundEnd';
    return ctx.move(n, seat, [tile], null, scores);   // aynı koltuk yeni eli dağıtır
  };
  // Bitirmek isteyen taşı ortadaki 🏁 yerine atar; el orada kontrol edilir.
  // Normal atma yerine atılan taş, el bitik olsa bile oyunu sürdürür (okeyle bitmeyi beklemek için).
  // Puan: normal 2, çift 4, okey atarak = ayar (varsayılan 4), çiftle okey atarak = okey puanının 2 katı.
  if (finish) {
    const rest = [...hand]; rest.splice(rest.indexOf(tile), 1);
    const how = handDone(rest, okey);
    if (!how) { ctx.toast(t('gm.ok.notDone'), 'err'); return false; }
    const byOkey = tile === okey; const op = s.okeyPts ?? 4;
    return endRound(seat, how === 'cift' ? (byOkey ? 'ciftOkey' : 'cift') : (byOkey ? 'okey' : 'seri'),
      how === 'cift' ? (byOkey ? op * 2 : 4) : (byOkey ? op : 2));
  }
  if (s.deck_count <= 0) return endRound(null, 'draw', 0);
  return ctx.move(n, next, [tile]);
}

// ─── Otomatik per: en çok taşı kullanan seri/küt dizilişi ────────────────
type Meld = string[];
/** Eli perlere ayırır: { melds, rest }. Okey (joker) taşları eksik yerleri doldurur. */
export function autoMelds(hand: string[], okey: string): { melds: Meld[]; rest: string[] } {
  const wilds = hand.filter((x) => x === okey);
  const real = hand.filter((x) => x !== okey);
  const rv = (x: string) => (x === 'j' ? okey : x);
  // değer → taş listesi
  const pool = new Map<string, string[]>();
  for (const x of real) { const k = rv(x); pool.set(k, [...(pool.get(k) ?? []), x]); }
  const memo = new Map<string, { n: number; melds: Meld[] }>();
  const key = (w: number) => [...pool.entries()].filter(([, v]) => v.length).map(([k, v]) => k + '=' + [...v].sort().join('')).sort().join(',') + ':' + w;
  const take = (k: string) => pool.get(k)!.pop()!;
  const put = (k: string, x: string) => pool.get(k)!.push(x);
  const first = () => { const ks = [...pool.entries()].filter(([, v]) => v.length).map(([k]) => k).sort((a, b) => COLORS.indexOf(col(a)) - COLORS.indexOf(col(b)) || num(a) - num(b)); return ks[0]; };
  function best(w: number): { n: number; melds: Meld[] } {
    const f = first(); if (!f) return { n: 0, melds: [] };
    const mk = key(w); if (memo.has(mk)) return memo.get(mk)!;
    // a) bu taş artık kalsın
    const x0 = take(f); let res = best(w); res = { n: res.n, melds: res.melds }; put(f, x0);
    const tryMeld = (vals: (string | null)[]) => {
      const need = vals.filter((v) => v === null).length; if (need > w) return;
      const got: [string, string][] = []; let okk = true;
      for (const v of vals) { if (v === null) continue; if (!pool.get(v)?.length) { okk = false; break; } got.push([v, take(v)]); }
      if (okk) {
        let wi = 0; const meld = vals.map((v) => (v === null ? wilds[w - need + wi++] ?? okey : got.find(([k]) => k === v)![1]));
        const r = best(w - need);
        if (r.n + vals.length > res.n) res = { n: r.n + vals.length, melds: [meld, ...r.melds] };
      }
      got.reverse().forEach(([k, x]) => put(k, x));
    };
    const c = col(f), n = num(f);
    // küt: aynı sayı farklı renk
    const others = COLORS.filter((q) => q !== c);
    for (let mask = 0; mask < 8; mask++) {
      const use = others.filter((_, b) => mask & (1 << b));
      for (const size of [3, 4]) {
        const nw = size - 1 - use.length; if (nw < 0 || use.length + 1 + nw > 4) continue;
        tryMeld([f, ...use.map((q) => q + n), ...Array(nw).fill(null)]);
      }
    }
    // seri: f en küçük ya da önünde joker
    for (let pre = 0; pre <= Math.min(w, n - 1, 2); pre++) for (let len = 3; len <= 13; len++) {
      const vals: (string | null)[] = []; for (let i = 0; i < pre; i++) vals.push(null);
      let bad = false;
      for (let k = 0; vals.length < len; k++) { const v = n + k; if (v > 14) { bad = true; break; } vals.push(k === 0 ? f : c + (v === 14 ? 1 : v)); if (v === 14) break; }
      if (bad || vals.length < len) continue;
      // eksik taşlar jokerle doldurulur
      const filled = vals.map((v, i) => (i < pre || v === f ? v : pool.get(v!)?.length ? v : null));
      tryMeld(filled);
    }
    // 1, sonda: 12-13-1 gibi
    if (n === 1) for (let len = 3; len <= 13; len++) {
      const vals: (string | null)[] = [];
      for (let v = 14 - len + 1; v <= 13; v++) vals.push(pool.get(c + v)?.length ? c + v : null);
      vals.push(f);
      tryMeld(vals);
    }
    memo.set(mk, res);
    return res;
  }
  const r = best(wilds.length);
  const usedIdx = new Set<string>(); const all = [...hand];
  const melds = r.melds.map((m) => m.map((x) => { const i = all.findIndex((y, j) => y === x && !usedIdx.has(String(j))); usedIdx.add(String(i)); return x; }));
  const rest = all.filter((_, j) => !usedIdx.has(String(j)));
  return { melds, rest };
}
export function autoPairs(hand: string[], okey: string): { melds: Meld[]; rest: string[] } {
  const left = [...hand]; const melds: Meld[] = [];
  const rv = (x: string) => (x === 'j' ? okey : x);
  for (let i = 0; i < left.length; i++) {
    if (left[i] === okey) continue;
    const j = left.findIndex((y, k) => k > i && y !== okey && rv(y) === rv(left[i]));
    if (j > 0) { melds.push([left[i], left[j]]); left.splice(j, 1); left.splice(i, 1); i--; }
  }
  const wl = left.filter((x) => x === okey); const rest = left.filter((x) => x !== okey);
  while (wl.length && rest.length) melds.push([rest.shift()!, wl.shift()!]);
  return { melds, rest: [...rest, ...wl] };
}

// ─── Istaka: 2 sıra × 14 yuva (yerel olarak saklanır) ────────────────────
export const ROW = 14, SLOTS = ROW * 2;
const orderKey = (room: string, seat: number) => `okey2_${room}_${seat}`;
let dropSlot = -1;
const save = (room: string, seat: number, slots: (string | null)[]) => localStorage.setItem(orderKey(room, seat), JSON.stringify(slots));
/** x'i j yuvasına koyar; j doluysa aynı sıradaki taşlar en yakın boşluğa doğru kayıp yer açar */
function insertAt(slots: (string | null)[], j: number, x: string): boolean {
  if (!slots[j]) { slots[j] = x; return true; }
  const r0 = Math.floor(j / ROW) * ROW, r1 = r0 + ROW - 1;
  let e = -1;
  for (let k = j + 1; k <= r1; k++) if (!slots[k]) { e = k; break; }
  if (e >= 0) { for (let k = e; k > j; k--) slots[k] = slots[k - 1]; slots[j] = x; return true; }
  for (let k = j - 1; k >= r0; k--) if (!slots[k]) { e = k; break; }
  if (e >= 0) { for (let k = e; k < j; k++) slots[k] = slots[k + 1]; slots[j] = x; return true; }
  return false;
}
function arrange(room: string, seat: number, hand: string[]): (string | null)[] {
  let saved: (string | null)[] = [];
  try { saved = JSON.parse(localStorage.getItem(orderKey(room, seat)) || '[]'); } catch { /* yok */ }
  const slots: (string | null)[] = Array(SLOTS).fill(null);
  const left = [...hand];
  saved.slice(0, SLOTS).forEach((x, i) => { if (!x) return; const k = left.indexOf(x); if (k >= 0) { slots[i] = x; left.splice(k, 1); } });
  for (const x of left) {
    if (dropSlot >= 0 && insertAt(slots, dropSlot, x)) { dropSlot = -1; continue; }
    let i = slots.indexOf(null);
    dropSlot = -1; if (i < 0) i = 0;
    slots[i] = x;
  }
  if (left.length) save(room, seat, slots);   // yeni taşın yeri sonraki çizimlerde de korunsun
  return slots;
}
function layout(groups: Meld[], rest: string[]): (string | null)[] {
  const slots: (string | null)[] = Array(SLOTS).fill(null); let pos = 0;
  const place = (g: string[]) => {
    const row = Math.floor(pos / ROW); const room = (row + 1) * ROW - pos;
    if (g.length > room && row === 0) pos = ROW;
    for (const x of g) { if (pos >= SLOTS) pos = slots.indexOf(null); slots[pos++] = x; }
    if (pos % ROW !== 0) pos++;
  };
  groups.forEach(place);
  if (rest.length) { if (pos < ROW && pos + rest.length > ROW) pos = ROW; for (const x of rest) { if (pos >= SLOTS || slots[pos]) pos = slots.indexOf(null); slots[pos++] = x; } }
  return slots;
}

const NAMES: Record<string, string> = { r: 'red', y: 'yel', b: 'blu', k: 'blk' };
export const tileHtml = (x: string, okey: string, attrs = '') => x === 'j'
  ? `<button class="tile fake" data-tile="j" ${attrs}><span>♣</span><i>✦</i></button>`
  : `<button class="tile ${NAMES[col(x)]} ${x === okey ? 'wild' : ''}" data-tile="${x}" ${attrs}><span>${num(x)}</span><i>${x === okey ? '★' : '●'}</i></button>`;
const backs = (n: number) => `<span class="tbacks">${Array.from({ length: Math.min(n, 15) }, () => '<i></i>').join('')}</span>`;

let sel = -1;
const redealing = new Set<number>();
async function nextRound(ctx: Ctx, s: OS) {
  if (redealing.has(ctx.room.version)) return;
  redealing.add(ctx.room.version);
  await sleep(3500);
  const d = ((s.dealer ?? ctx.room.turn) + 1) % 4;
  await ctx.redeal({ phase: 'discard', discards: [[], [], [], []], round: (s.round ?? 1) + 1, rounds: s.rounds, totals: s.totals, first: s.first, dealer: d, last: null, okeyPts: s.okeyPts, start: s.start, parti: s.parti, wins: s.wins }, d);
}

export const okey: Engine = {
  init: (_n, settings) => ({ phase: 'discard', discards: [[], [], [], []], rounds: Math.min(Math.max(Number(settings?.rounds) || 1, 1), 15), okeyPts: Math.min(Math.max(Number(settings?.okeyPts) || 4, 2), 10),
    ...((st: number) => ({ start: st, totals: [st, st, st, st], parti: 1, wins: [0, 0, 0, 0] }))(Math.min(Math.max(Number(settings?.start) || 20, 5), 20)) }),
  status(ctx) {
    const s = ctx.room.state as OS;
    if (s.result === 'win' && (s.rounds ?? 1) > 1) return t('gm.matchWon').replace('{n}', ctx.seatName(s.winner!)) + ` · ${(s.wins ?? [])[s.winner!] ?? 0} ${t('gm.ok.partiN')}`;
    if (s.result === 'win') return t('gm.ok.won').replace('{n}', ctx.seatName(s.winner!)) + (s.how ? ' · ' + howTxt(s.how) : '');
    if (s.result === 'draw') return (s.rounds ?? 1) > 1 ? t('gm.matchDraw') : t('gm.ok.draw');
    const r = (s.rounds ?? 1) > 1 ? t('gm.ok.parti').replace('{n}', String(s.parti ?? 1)).replace('{m}', String(s.rounds)) + ' · ' : '';
    if (s.phase === 'roundEnd') return r + (s.last ? t('gm.ok.won').replace('{n}', ctx.seatName(s.last.seat)) + ` (+${s.last.pts})` : t('gm.ok.draw'));
    return `${r}${t('gm.ok.deck')}: ${s.deck_count}`;
  },
  render(ctx) {
    const s = ctx.room.state as OS;
    const root0 = () => ctx.el.firstElementChild as HTMLElement;
    const ok = okeyOf(s.indicator);
    const turn = ctx.room.turn; const playing = ctx.room.status === 'playing' && !s.result;
    const myTurn = playing && ctx.controls(turn) && turn === ctx.view && !isBot(ctx, turn);
    const hand = ctx.hands[ctx.view] ?? [];
    const slots = arrange(ctx.room.id, ctx.view, hand);
    if (sel >= 0 && !slots[sel]) sel = -1;
    const leftSeat = (ctx.view + 3) % 4;
    const top = (seat: number) => { const d = s.discards[seat] ?? []; return d.length ? d[d.length - 1] : null; };
    const canDraw = myTurn && s.phase === 'draw';
    const canThrow = myTurn && s.phase === 'discard';
    const done = canThrow && hand.length === 15 ? [...new Set(hand)].find((x) => { const r = [...hand]; r.splice(r.indexOf(x), 1); return !!handDone(r, ok); }) : undefined;
    const opp = [1, 2, 3].map((r) => {
      const seat = (ctx.view + r) % 4;
      return `<div class="opp r${r} ${turn === seat && playing ? 'turn' : ''}"><small>${esc(ctx.seatName(seat))}</small>${backs(ctx.counts[seat] ?? 0)}</div>`;
    }).join('');
    // atılan taşlar: her oyuncunun sağ önünde (benim için sağda: sağdaki oyuncu bundan çeker)
    const pile = (seat: number, cls: string, attrs: string) => { const tp = top(seat); const n = (s.discards[seat] ?? []).length;
      return `<div class="dpile ${cls}">${tp ? tileHtml(tp, ok, attrs) : '<span class="tile empty"></span>'}${n > 1 ? `<em>${n}</em>` : ''}</div>`; };
    ctx.el.innerHTML = `<div class="okw"><div class="ctable okey felt">${opp}
      ${pile(leftSeat, 'p-left', canDraw ? 'data-take' : 'disabled')}
      ${pile((ctx.view + 2) % 4, 'p-top', 'disabled')}${pile((ctx.view + 1) % 4, 'p-right', 'disabled')}
      <div class="center"><div class="ind"><small>${esc(t('gm.ok.indicator'))}</small>${tileHtml(s.indicator, '', 'disabled')}</div>
        <button class="deck ${canDraw ? 'can' : ''}" data-deck ${canDraw && s.deck_count > 0 ? '' : 'disabled'}><span class="tile back"></span><b>${s.deck_count}</b></button>
        ${canThrow ? `<div class="finpad ${done ? 'pulse' : ''}" data-finishzone title="${esc(t('gm.ok.finPad'))}">🏁<small>${esc(t('gm.ok.finish'))}</small></div>` : ''}</div>
      <div class="dpile p-me drop-throw ${canThrow ? 'can' : ''}" data-throwzone>${top(ctx.view) ? tileHtml(top(ctx.view)!, ok, 'disabled') : `<span class="tile empty">${canThrow ? '⬇' : ''}</span>`}</div>
    </div>
      <div class="istaka ${turn === ctx.view && playing ? 'turn' : ''}">${[0, 1].map((row) => `<div class="shelf">${slots.slice(row * ROW, row * ROW + ROW).map((x, k) => {
        const i = row * ROW + k;
        return `<div class="slot" data-slot="${i}">${x ? tileHtml(x, ok, `data-i="${i}"`).replace('class="tile', `class="tile${i === sel ? ' sel' : ''}${x === done ? ' fin' : ''}`) : ''}</div>`; }).join('')}</div>`).join('')}</div>
      <div class="ok-act">
        <button class="btn btn-sm" data-auto="seri">✨ ${esc(t('gm.ok.autoRun'))}</button>
        <button class="btn btn-sm btn-ghost" data-auto="cift">👯 ${esc(t('gm.ok.sortPair'))}</button>
        ${myTurn && !s.result && s.phase !== 'roundEnd' && hand.includes(s.indicator) && !(s.shown ?? []).includes(ctx.view) && !(s.discards[ctx.view] ?? []).length
          ? `<button class="btn btn-sm btn-gold" data-show>🀄 ${esc(t('gm.ok.showInd'))}</button>` : ''}
        ${canThrow ? `<button class="btn btn-primary btn-sm" data-throw ${sel < 0 ? 'disabled' : ''}>⬇ ${esc(t('gm.ok.throw'))}</button>
          <button class="btn btn-sm btn-gold ${done ? 'pulse' : ''}" data-finish ${sel < 0 ? 'disabled' : ''}>🏁 ${esc(t('gm.ok.finish'))}</button>` : ''}
        <span class="muted small">${esc(canDraw ? t('gm.ok.drawHint2') : canThrow ? (done ? t('gm.ok.canFinish') : t('gm.ok.throwHint2')) : t('gm.ok.dragHint'))}</span>
      </div></div>`;
    if (s.phase === 'roundEnd') {
      root0().insertAdjacentHTML('afterbegin', `<div class="ok-round">${s.last ? `🏁 <b>${esc(ctx.seatName(s.last.seat))}</b> ${esc(t('gm.ok.finished'))} (${esc(howTxt(s.last.how))}) · ${esc(t('gm.ok.othersDrop').replace('{n}', String(s.last.pts)))}` : esc(t('gm.ok.draw'))}
        ${s.partiWin != null ? `<div>🏆 <b>${esc(ctx.seatName(s.partiWin))}</b> ${esc(t('gm.ok.partiWon'))}</div>` : ''}
        <div class="small">${[0, 1, 2, 3].map((i) => `${esc(ctx.seatName(i))}: <b>${(s.partiTotals ?? s.totals ?? [])[i] ?? 0}</b>${(s.rounds ?? 1) > 1 ? ` <span class="muted">(${(s.wins ?? [])[i] ?? 0}🏆)</span>` : ''}`).join(' · ')}</div><div class="muted small">${esc(t('gm.ok.nextHand'))}</div></div>`);
      if (ctx.controls(turn)) nextRound(ctx, s);
      return;
    }
    const rerender = () => okey.render(ctx);
    const root = ctx.el.firstElementChild as HTMLElement;
    const act = async (f: () => Promise<unknown>) => { try { await f(); } catch (err) { ctx.toast(gameErr(err), 'err'); } };
    const throwTile = (i: number, finish = false) => act(async () => {
      const x = slots[i]; if (!x) return;
      if (finish) { if (await discard(ctx, s, ctx.view, x, true)) sel = -1; return; }
      slots[i] = null; save(ctx.room.id, ctx.view, slots); sel = -1; await discard(ctx, s, ctx.view, x);
    });
    enableDrag(root, {
      handle: '.slot .tile, [data-deck]:not([disabled]), [data-take]',
      target: '.slot, [data-throwzone], [data-finishzone], .okey .center .deck, .okey .center .ind',
      onTap: (src) => {
        if (src.matches('[data-deck]')) return act(() => ctx.rpc('okey_draw', { src: 'deck' }));
        if (src.matches('[data-take]')) return act(() => ctx.rpc('okey_draw', { src: 'discard' }));
        const i = Number(src.dataset.i);
        if (sel === -1) sel = i; else if (sel === i) sel = -1;
        else { const x = slots[sel]!; slots[sel] = null; if (!insertAt(slots, i, x)) { slots[sel] = slots[i]; slots[i] = x; } save(ctx.room.id, ctx.view, slots); sel = -1; }
        rerender();
      },
      onDrop: (src, dst) => {
        if (!dst) return;
        if (src.matches('[data-deck], [data-take]')) {
          if (!dst.matches('.slot') || !canDraw) return;
          dropSlot = Number(dst.dataset.slot);
          return act(() => ctx.rpc('okey_draw', { src: src.matches('[data-deck]') ? 'deck' : 'discard' }));
        }
        const i = Number(src.dataset.i);
        if (dst.matches('[data-throwzone]')) { if (canThrow) throwTile(i); return; }
        // ortaya (bitirme yeri, deste ya da gösterge) atılan taş: bitirme denemesi, el kontrol edilir
        if (dst.matches('[data-finishzone], .deck, .ind')) { if (canThrow) throwTile(i, true); return; }
        const j = Number(dst.dataset.slot); if (i === j) return;
        // araya bırakılan taş: diğerleri kayıp yer açar (sıra doluysa yer değiştirir)
        const x = slots[i]!; slots[i] = null;
        if (!insertAt(slots, j, x)) { slots[i] = slots[j]; slots[j] = x; }
        save(ctx.room.id, ctx.view, slots); sel = -1; rerender();
      },
    });
    root.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const au = el.closest<HTMLElement>('[data-auto]');
      if (au) { const r = au.dataset.auto === 'seri' ? autoMelds(hand, ok) : autoPairs(hand, ok); save(ctx.room.id, ctx.view, layout(r.melds, r.rest)); sel = -1; return rerender(); }
      if (el.closest('[data-show]')) return act(() => ctx.move({ ...s, shown: [...(s.shown ?? []), ctx.view],
        totals: (s.totals ?? [20, 20, 20, 20]).map((x, i) => (i === ctx.view ? x : Math.max(1, x - 1))) }, turn));
      if (el.closest('[data-throw]') && sel >= 0) return throwTile(sel);
      if (el.closest('[data-finish]') && sel >= 0) return throwTile(sel, true);
    });
  },
  async bot(ctx, seat) {
    const s = ctx.room.state as OS;
    if (s.result) return;
    if (s.phase === 'roundEnd') return nextRound(ctx, s);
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
const howTxt = (h: string) => h === 'cift' ? t('gm.ok.cift') : h === 'okey' ? t('gm.ok.okeyFinish') : h === 'ciftOkey' ? t('gm.ok.ciftOkey') : t('gm.ok.normal');
const isBot = (ctx: Ctx, seat: number) => { const p = ctx.players.find((x) => x.seat === seat); return !!p && (p.is_bot || p.left_game); };
