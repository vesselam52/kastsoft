// Tavla (tavla/backgammon): zarlar sunucuda atılır, hamle kuralları, bot
import { enableDrag } from './drag';
import { t, esc } from '../lang';
import { gameErr, sleep, type Ctx, type Engine } from './core';

// pts[i] > 0: beyaz (ilk başlayan koltuk), < 0: siyah. Beyaz 23→0 yönünde, siyah 0→23 yönünde ilerler.
export interface TS { target?: number; totals?: number[]; gameEnd?: { seat: number; pts: number; mars: boolean } | null; game?: number; pts: number[]; bar: [number, number]; off: [number, number]; dice?: number[]; left: number[]; rolled: boolean; first: number; result?: string; mars?: boolean; moved?: [number, number][] }
type Step = [number, number, number]; // [nereden (-1 = bar), nereye (-2 = dışarı), zar]

const START = (() => { const p = Array(24).fill(0); p[23] = 2; p[12] = 5; p[7] = 3; p[5] = 5; p[0] = -2; p[11] = -5; p[16] = -3; p[18] = -5; return p; })();
const clone = (s: TS): TS => ({ ...s, pts: [...s.pts], bar: [...s.bar] as [number, number], off: [...s.off] as [number, number], left: [...s.left] });

function steps(s: TS, w: boolean, d: number): Step[] {
  const ci = w ? 0 : 1, sg = w ? 1 : -1, out: Step[] = [];
  const free = (i: number) => s.pts[i] * sg >= -1;
  if (s.bar[ci] > 0) { const to = w ? 24 - d : d - 1; if (free(to)) out.push([-1, to, d]); return out; }
  const home = w ? s.pts.every((v, i) => i < 6 || v * sg <= 0) : s.pts.every((v, i) => i > 17 || v * sg <= 0);
  for (let i = 0; i < 24; i++) {
    if (s.pts[i] * sg <= 0) continue;
    const to = w ? i - d : i + d;
    if (to >= 0 && to < 24) { if (free(to)) out.push([i, to, d]); continue; }
    if (!home) continue;
    if (to === -1 || to === 24) { out.push([i, -2, d]); continue; }
    // daha büyük zarla dışarı: daha geride pul yoksa
    const behind = w ? s.pts.slice(i + 1, 6).some((v) => v > 0) : s.pts.slice(18, i).some((v) => v < 0);
    if (!behind) out.push([i, -2, d]);
  }
  return out;
}
export function doStep(s: TS, w: boolean, [f, to, d]: Step): TS {
  const n = clone(s), ci = w ? 0 : 1, sg = w ? 1 : -1;
  if (f === -1) n.bar[ci]--; else n.pts[f] -= sg;
  if (to === -2) n.off[ci]++;
  else {
    if (n.pts[to] * sg === -1) { n.pts[to] = 0; n.bar[1 - ci]++; }  // kırma
    n.pts[to] += sg;
  }
  n.left.splice(n.left.indexOf(d), 1);
  n.moved = [...(n.moved ?? []), [f, to]];
  return n;
}
/** Kalan zarlarla yapılabilecek en uzun hamle dizileri */
function seqs(s: TS, w: boolean, cap = 4000): { seq: Step[]; end: TS }[] {
  const res: { seq: Step[]; end: TS }[] = [];
  const rec = (st: TS, seq: Step[]) => {
    if (res.length > cap) return;
    let any = false;
    for (const d of [...new Set(st.left)]) for (const m of steps(st, w, d)) { any = true; rec(doStep(st, w, m), [...seq, m]); }
    if (!any) res.push({ seq, end: st });
  };
  rec(s, []);
  const max = Math.max(...res.map((r) => r.seq.length));
  let best = res.filter((r) => r.seq.length === max);
  // tek zar oynanabiliyorsa büyük olan oynanmalı
  if (max === 1 && s.left.length === 2 && s.left[0] !== s.left[1]) {
    const big = Math.max(...s.left);
    if (best.some((r) => r.seq[0][2] === big)) best = best.filter((r) => r.seq[0][2] === big);
  }
  return best;
}
const allowed = (s: TS, w: boolean): Step[] => {
  const uniq = new Map<string, Step>();
  for (const r of seqs(s, w)) if (r.seq.length) uniq.set(r.seq[0].join(','), r.seq[0]);
  return [...uniq.values()];
};

function evalFor(s: TS, w: boolean): number {
  const sg = w ? 1 : -1, ci = w ? 0 : 1;
  let pipMe = s.bar[ci] * 25, pipOp = s.bar[1 - ci] * 25, blots = 0, made = 0;
  s.pts.forEach((v, i) => {
    const mine = v * sg;
    if (mine > 0) { pipMe += mine * (w ? i + 1 : 24 - i); if (mine === 1) blots += (w ? i < 18 : i > 5) ? 1.5 : 0.6; else made += (w ? i < 6 : i > 17) ? 2 : 1; }
    else if (mine < 0) pipOp += -mine * (w ? 24 - i : i + 1);
  });
  return (pipOp - pipMe) + made * 4 - blots * 7 + s.off[ci] * 6 + s.bar[1 - ci] * 12;
}

let work: { ver: number; s: TS } | null = null;
let selFrom: number | null = null;

async function finishTurn(ctx: Ctx, s: TS) {
  const w = ctx.room.turn === s.first, ci = w ? 0 : 1, other = (ctx.room.turn + 1) % 2;
  const n: TS = { ...s, rolled: false, left: [], dice: s.dice };
  work = null; selFrom = null;
  if (n.off[ci] === 15) {
    const mars = n.off[1 - ci] === 0;
    const me = ctx.room.turn, target = s.target ?? 1, pts = mars ? 2 : 1;
    const totals = (s.totals ?? [0, 0]).map((x, i) => (i === me ? x + pts : x));
    n.totals = totals; n.gameEnd = { seat: me, pts, mars };
    const scores = totals.map((score, seat) => ({ seat, score }));
    if (target <= 1 || totals[me] >= target) {
      n.result = 'win'; n.mars = mars;
      return ctx.move(n, other, [], [{ seat: me, result: 'win', points: target <= 1 ? (mars ? 20 : 10) : 10 + target * 2 }, { seat: other, result: 'loss', points: 0 }], scores);
    }
    return ctx.move(n, me, [], null, scores);   // kazanan yeni oyunu başlatır
  }
  return ctx.move(n, other);
}

const redealing = new Set<number>();
async function nextGame(ctx: Ctx, s: TS) {
  if (redealing.has(ctx.room.version)) return;
  redealing.add(ctx.room.version);
  await sleep(3000);
  await ctx.redeal({ pts: START, bar: [0, 0], off: [0, 0], left: [], rolled: false, target: s.target, totals: s.totals, game: (s.game ?? 1) + 1, first: s.first, gameEnd: null, dice: null }, ctx.room.turn);
}

export const tavla: Engine = {
  init: (_n, settings) => ({ pts: START, bar: [0, 0], off: [0, 0], left: [], rolled: false, target: Math.min(Math.max(Number(settings?.rounds) || 1, 1), 15), totals: [0, 0], game: 1 }),
  status(ctx) {
    const s = ctx.room.state as TS;
    if (s.result && (s.target ?? 1) > 1) return t('gm.matchWon').replace('{n}', ctx.seatName(s.gameEnd?.seat ?? 0)) + ` · ${(s.totals ?? []).join(' – ')}`;
    if (s.result) return t('gm.tv.win') + (s.mars ? ' · ' + t('gm.tv.mars') : '');
    const m = (s.target ?? 1) > 1 ? `${t('gm.tv.match').replace('{n}', String(s.target))} · ${ctx.seatName(0)} ${(s.totals ?? [0, 0])[0]} – ${(s.totals ?? [0, 0])[1]} ${ctx.seatName(1)} · ` : '';
    if (s.gameEnd) return m + t('gm.ok.won').replace('{n}', ctx.seatName(s.gameEnd.seat)) + ` (+${s.gameEnd.pts})`;
    return m + (s.rolled ? `🎲 ${s.dice?.join(' – ')}` : t('gm.tv.roll'));
    return s.rolled ? `🎲 ${s.dice?.join(' – ')}` : t('gm.tv.roll');
  },
  render(ctx) {
    const base = ctx.room.state as TS;
    const myTurn = ctx.room.status === 'playing' && ctx.controls(ctx.room.turn) && !isBotSeat(ctx, ctx.room.turn);
    if (!work || work.ver !== ctx.room.version) { work = { ver: ctx.room.version, s: clone({ ...base, moved: [] }) }; selFrom = null; }
    const s = myTurn ? work.s : base;
    const w = ctx.room.turn === base.first;          // sırası gelen beyaz mı
    const iAmW = ctx.view === base.first;
    const can = myTurn && s.rolled && !s.gameEnd ? allowed(s, w) : [];
    const froms = new Set(can.map((m) => m[0]));
    const tos = new Set(can.filter((m) => m[0] === selFrom).map((m) => m[1]));
    // Ekran: benim evim sağ altta. Beyaz için gerçek indeks, siyah için ayna.
    const map = (d: number) => (iAmW ? d : 23 - d);
    const point = (d: number, top: boolean) => {
      const i = map(d); const v = s.pts[i]; const n = Math.abs(v); const col = v > 0 ? 'w' : 'b';
      const chips = Array.from({ length: Math.min(n, 5) }, (_, k) => `<span class="chip-c ${col}">${k === 4 && n > 5 ? n : ''}</span>`).join('');
      const cls = ['pt', top ? 'top' : 'bot', d % 2 ? 'odd' : 'even', froms.has(i) ? 'can' : '', selFrom === i ? 'sel' : '', tos.has(i) ? 'to' : '',
        base.moved?.some(([, x]) => x === i) && !myTurn ? 'last' : ''].join(' ');
      return `<button class="${cls}" data-pt="${i}">${chips}</button>`;
    };
    const row = (ds: number[], top: boolean) => ds.map((d) => point(d, top));
    const top = row([12, 13, 14, 15, 16, 17], true).join('') + '<div class="bar-c" data-pt="-1">' + barChips(s, iAmW ? 1 : 0, false, false) + '</div>' + row([18, 19, 20, 21, 22, 23], true).join('');
    const bot = row([11, 10, 9, 8, 7, 6], false).join('') + '<div class="bar-c" data-pt="-1">' + barChips(s, iAmW ? 0 : 1, froms.has(-1), selFrom === -1) + '</div>' + row([5, 4, 3, 2, 1, 0], false).join('');
    const offMe = s.off[iAmW ? 0 : 1], offOp = s.off[iAmW ? 1 : 0];
    ctx.el.innerHTML = `<div class="tavla"><div class="tv-board"><div class="tv-row">${top}</div><div class="tv-mid">${dice(s)}</div><div class="tv-row">${bot}</div></div>
      <div class="tv-off"><div class="off-op">${offOp} ✓</div><button class="off-me ${tos.has(-2) ? 'to' : ''}" data-pt="-2">${esc(t('gm.tv.off'))}<b>${offMe}</b></button></div></div>
      <div class="tv-act">${myTurn && !s.rolled ? `<button class="btn btn-primary" data-roll>🎲 ${esc(t('gm.tv.rollBtn'))}</button>` : ''}
        ${myTurn && s.rolled ? `<button class="btn btn-ghost btn-sm" data-undo ${(s.moved ?? []).length ? '' : 'disabled'}>↶ ${esc(t('gm.tv.undo'))}</button>
          <button class="btn btn-primary" data-done ${can.length ? 'disabled' : ''}>✓ ${esc(t(can.length ? 'gm.tv.moveOn' : (s.moved ?? []).length ? 'gm.tv.done' : 'gm.tv.noMove'))}</button>` : ''}</div>`;
    if (base.gameEnd && !base.result) {
      ctx.el.querySelector('.tv-act')!.innerHTML = `<div class="ok-round">🏁 <b>${esc(ctx.seatName(base.gameEnd.seat))}</b> +${base.gameEnd.pts}${base.gameEnd.mars ? ' (' + esc(t('gm.tv.mars')) + ')' : ''}<div class="muted small">${esc(t('gm.tv.nextGame'))}</div></div>`;
      if (ctx.controls(ctx.room.turn)) nextGame(ctx, base);
      return;
    }
    if (!myTurn) return;
    ctx.el.querySelector('[data-roll]')?.addEventListener('click', async (e) => {
      (e.target as HTMLButtonElement).disabled = true;
      try { await ctx.rpc('tavla_roll', {}); } catch (err) { ctx.toast(gameErr(err), 'err'); }
    });
    ctx.el.querySelector('[data-undo]')?.addEventListener('click', () => { work = null; tavla.render(ctx); });
    ctx.el.querySelector('[data-done]')?.addEventListener('click', async (e) => { (e.target as HTMLButtonElement).disabled = true; await finishTurn(ctx, work!.s); });
    const pick = (i: number) => {
      if (selFrom !== null && tos.has(i)) {
        const m = can.filter((x) => x[0] === selFrom && x[1] === i).sort((a, b2) => a[2] - b2[2])[0];
        work!.s = doStep(work!.s, w, m); selFrom = null;
        tavla.render(ctx);
        if (!allowed(work!.s, w).length) setTimeout(() => ctx.el.querySelector<HTMLButtonElement>('[data-done]')?.focus(), 50);
        return;
      }
      selFrom = froms.has(i) ? i : null;
      tavla.render(ctx);
    };
    enableDrag(ctx.el.querySelector<HTMLElement>('.tavla')!, {
      handle: '[data-pt]', target: '[data-pt]',
      onTap: (src) => pick(Number(src.dataset.pt)),
      onDrop: (src, dst) => {
        const from = Number(src.dataset.pt); if (!froms.has(from)) return;
        selFrom = from;
        if (!dst) return tavla.render(ctx);
        const to = Number(dst.dataset.pt);
        if (can.some((m) => m[0] === from && m[1] === to)) { pick(to); } else tavla.render(ctx);
      },
    });
  },
  async bot(ctx, seat) {
    let s = ctx.room.state as TS;
    if (s.result) return;
    if (s.gameEnd) return nextGame(ctx, s);
    if (!s.rolled) { await ctx.rpc('tavla_roll', {}); return; }   // sonraki turda hamle yapılır
    const w = seat === s.first;
    const opts = seqs(clone({ ...s, moved: [] }), w);
    let best = opts[0]?.end ?? clone({ ...s, moved: [] }), bv = -Infinity;
    for (const o of opts) { const v = evalFor(o.end, w) + Math.random(); if (v > bv) { bv = v; best = o.end; } }
    await sleep(400);
    s = best;
    await finishTurn(ctx, s);
  },
};

const isBotSeat = (ctx: Ctx, seat: number) => { const p = ctx.players.find((x) => x.seat === seat); return !!p && (p.is_bot || p.left_game); };
const barChips = (s: TS, ci: number, can: boolean, sel: boolean) =>
  `<button class="bar-in ${can ? 'can' : ''} ${sel ? 'sel' : ''}" data-pt="-1">${Array.from({ length: s.bar[ci] }, () => `<span class="chip-c ${ci === 0 ? 'w' : 'b'}"></span>`).join('')}</button>`;
// Zar yüzü: 3x3 ızgarada noktalar
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const die = (d: number, used: boolean) => `<span class="die ${used ? 'used' : ''}">${Array.from({ length: 9 }, (_, i) => `<i${PIPS[d].includes(i) ? ' class="on"' : ''}></i>`).join('')}</span>`;
const left = (s: TS) => s.left ?? [];
const dice = (s: TS) => {
  if (!s.dice) return '';
  const dbl = s.dice[0] === s.dice[1]; const l = left(s);
  const used = (d: number, i: number) => s.rolled && !dbl && !l.includes(d) && !(i === 1 && s.dice![0] === d);
  return `<span class="dice ${s.rolled ? 'roll' : 'old'}">${s.dice.map((d, i) => die(d, used(d, i))).join('')}</span>${s.rolled && dbl ? `<small>×${l.length}</small>` : ''}`;
};
