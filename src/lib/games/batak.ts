// İhaleli batak: 4 kişi, 52 kart, kartlar sunucuda dağıtılır
import { enableDrag } from './drag';
import { t, esc } from '../lang';
import { SUIT, cardHtml, cardBack, gameErr, type Ctx, type Engine } from './core';

export interface BS {
  phase: 'bid' | 'trump' | 'play' | 'roundEnd' | 'over';
  dealer: number; round: number; rounds: number; first: number;
  bids: (number | null)[]; bidder: number; bid: number; trump: string;
  trick: { s: number; c: string }[]; tricks: number[]; broken: boolean; totals: number[];
  lastTrick?: { s: number; c: string }[]; lastWin?: number; roundPts?: number[];
}
const suit = (c: string) => c[0];
const val = (c: string) => Number(c.slice(1));
const ORDER = 'SHCD';
export const sortHand = (h: string[]) => [...h].sort((a, b) => ORDER.indexOf(suit(a)) - ORDER.indexOf(suit(b)) || val(b) - val(a));

export function legalCards(h: string[], s: BS): string[] {
  if (!s.trick.length) {
    const nonT = h.filter((c) => suit(c) !== s.trump);
    return !s.broken && nonT.length ? nonT : h;
  }
  const L = suit(s.trick[0].c);
  const same = h.filter((c) => suit(c) === L);
  const trickHasTrump = s.trick.some((x) => suit(x.c) === s.trump);
  if (same.length) {
    if (trickHasTrump && L !== s.trump) return same;
    const maxL = Math.max(...s.trick.filter((x) => suit(x.c) === L).map((x) => val(x.c)));
    const hi = same.filter((c) => val(c) > maxL);
    return hi.length ? hi : same;
  }
  const tr = h.filter((c) => suit(c) === s.trump);
  if (tr.length) {
    if (trickHasTrump) {
      const maxT = Math.max(...s.trick.filter((x) => suit(x.c) === s.trump).map((x) => val(x.c)));
      const hi = tr.filter((c) => val(c) > maxT);
      return hi.length ? hi : tr;
    }
    return tr;
  }
  return h;
}
function winner(trick: { s: number; c: string }[], trump: string): number {
  const L = suit(trick[0].c);
  let best = trick[0];
  for (const x of trick.slice(1)) {
    const bt = suit(best.c) === trump, xt = suit(x.c) === trump;
    if ((xt && !bt) || (suit(x.c) === suit(best.c) && val(x.c) > val(best.c)) || (!bt && !xt && suit(x.c) === L && suit(best.c) !== L)) best = x;
  }
  return best.s;
}

export function initState(dealer: number, round: number, rounds: number, totals: number[], first: number): BS {
  return { phase: 'bid', dealer, round, rounds, first, bids: [null, null, null, null], bidder: -1, bid: 0, trump: '', trick: [], tricks: [0, 0, 0, 0], broken: false, totals };
}

// ─── Hamleler ────────────────────────────────────────────────────────────
async function doBid(ctx: Ctx, s: BS, seat: number, v: number) {
  // İhale tur tur döner: pas diyen çıkar, geride tek kişi kalana kadar artırılabilir
  const n: BS = { ...s, bids: [...s.bids] }; n.bids[seat] = v;
  if (s.bids.every((x) => x === null)) n.dealer = (seat + 3) % 4;   // ilk söyleyenin solundaki dağıtandır, en son o söyler
  const active = [0, 1, 2, 3].filter((i) => n.bids[i] !== 0);
  const done = n.bids.every((x) => x !== null) && active.length <= 1;
  if (!done) { let nx = (seat + 1) % 4; while (n.bids[nx] === 0) nx = (nx + 1) % 4; return ctx.move(n, nx); }
  if (!active.length) { n.bidder = n.dealer; n.bid = 4; }   // herkes pas: dağıtan 4'le alır
  else { n.bidder = active[0]; n.bid = n.bids[active[0]] as number; }
  n.phase = 'trump';
  return ctx.move(n, n.bidder);
}
async function doTrump(ctx: Ctx, s: BS, tr: string) {
  return ctx.move({ ...s, trump: tr, phase: 'play' }, s.bidder);
}
async function doPlay(ctx: Ctx, s: BS, seat: number, c: string) {
  const n: BS = { ...s, trick: [...s.trick, { s: seat, c }], tricks: [...s.tricks] };
  if (suit(c) === s.trump) n.broken = true;
  if (n.trick.length < 4) return ctx.move(n, (seat + 1) % 4, [c]);
  const w = winner(n.trick, s.trump);
  n.tricks[w]++; n.lastTrick = n.trick; n.lastWin = w; n.trick = [];
  if (n.tricks.reduce((a, b) => a + b, 0) < 13) return ctx.move(n, w, [c]);
  // el bitti: puanla
  const pts = n.tricks.map((k, i) => (i === n.bidder ? (k >= n.bid ? k : -n.bid) : k));
  n.roundPts = pts; n.totals = n.totals.map((x, i) => x + pts[i]);
  const scores = n.totals.map((score, seat2) => ({ seat: seat2, score }));
  if (n.round >= n.rounds) {
    n.phase = 'over';
    const top = Math.max(...n.totals); const tops = n.totals.filter((x) => x === top).length;
    const fin = n.totals.map((x, i) => ({ seat: i, result: (x === top ? (tops > 1 ? 'draw' : 'win') : 'loss') as 'win' | 'draw' | 'loss', points: Math.max(0, x) }));
    return ctx.move(n, seat, [c], fin, scores);
  }
  n.phase = 'roundEnd';
  return ctx.move(n, seat, [c], null, scores);   // aynı koltuk yeni eli dağıtır
}
let bsel = '';
const redealing = new Set<number>();
async function nextRound(ctx: Ctx, s: BS) {
  if (redealing.has(ctx.room.version)) return;
  redealing.add(ctx.room.version);
  await new Promise((r) => setTimeout(r, 2500));
  const d = (s.dealer + 1) % 4;
  await ctx.redeal(initState(d, s.round + 1, s.rounds, s.totals, s.first), (d + 1) % 4);
}

// ─── Bot ─────────────────────────────────────────────────────────────────
function estimate(h: string[], tr: string) {
  let e = 0;
  for (const s of ORDER) {
    const cs = h.filter((c) => suit(c) === s); const n = cs.length;
    for (const c of cs) { const v = val(c); e += v === 14 ? 1 : v === 13 ? (n >= 2 ? 0.8 : 0.3) : v === 12 ? (n >= 3 ? 0.45 : 0.1) : 0; }
    if (s === tr) e += Math.max(0, n - 3) * 0.9;
  }
  return e;
}
const bestTrump = (h: string[]) => [...ORDER].sort((a, b) => estimate(h, b) - estimate(h, a))[0];

// ─── Motor ───────────────────────────────────────────────────────────────
export const batak: Engine = {
  init: (_n, settings) => ({ ...initState(0, 1, Math.min(Math.max(Number(settings?.rounds) || 5, 1), 20), [0, 0, 0, 0], 0), dealer: -1 }),
  status(ctx) {
    const s = ctx.room.state as BS;
    const tr = s.trump ? ` · ${t('gm.bt.trump')}: <b class="${s.trump === 'H' || s.trump === 'D' ? 'red' : ''}">${SUIT[s.trump]}</b>` : '';
    const bid = s.bidder >= 0 ? ` · ${t('gm.bt.bidder')}: ${esc(ctx.seatName(s.bidder))} (${s.bid})` : '';
    return `${t('gm.bt.round').replace('{n}', String(s.round)).replace('{m}', String(s.rounds))}${bid}${tr}`;
  },
  render(ctx) {
    const s = fix(ctx.room.state as BS, ctx);
    const turn = ctx.room.turn;
    const playing = ctx.room.status === 'playing';
    const myTurn = playing && ctx.controls(turn) && !isBot(ctx, turn);
    const hand = sortHand(ctx.hands[ctx.view] ?? []);
    const legal = myTurn && s.phase === 'play' ? new Set(legalCards(hand, s)) : new Set<string>();
    const seatsHtml = [1, 2, 3].map((r) => {
      const seat = (ctx.view + r) % 4;
      const tk = s.phase === 'play' || s.phase === 'roundEnd' ? ` · ${s.tricks[seat]} ${esc(t('gm.bt.tricks'))}` : '';
      const bid = s.bids[seat] === null ? '' : s.bids[seat] === 0 ? ` · ${esc(t('gm.bt.pass'))}` : ` · ${esc(t('gm.bt.bid'))} ${s.bids[seat]}`;
      return `<div class="opp r${r} ${turn === seat && playing ? 'turn' : ''}"><div class="backs">${Array.from({ length: Math.min(ctx.counts[seat] ?? 0, 13) }, cardBack).join('')}</div>
        <small>${esc(ctx.seatName(seat))}${bid}${tk}</small></div>`;
    }).join('');
    const shown = s.trick.length ? s.trick : s.phase === 'roundEnd' || s.phase === 'over' || (s.lastTrick && !s.trick.length && s.phase === 'play') ? s.lastTrick ?? [] : [];
    const justTook = !s.trick.length && s.lastTrick?.length && s.lastWin != null && s.lastWin >= 0 && (s.phase === 'play' || s.phase === 'roundEnd');
    const toR = justTook ? (s.lastWin! - ctx.view + 4) % 4 : -1;
    const center = shown.map((x) => `<div class="tc r${(x.s - ctx.view + 4) % 4} ${!s.trick.length && x.s === s.lastWin ? 'won' : ''} ${justTook ? 'go' + toR : ''}">${cardHtml(x.c, 'disabled')}</div>`).join('')
      + (justTook ? `<div class="took ${s.lastWin === ctx.view ? 'me' : ''}">${s.lastWin === ctx.view ? esc(t('gm.bt.youTook')) : esc(t('gm.bt.took').replace('{n}', ctx.seatName(s.lastWin!)))}
        ${s.phase === 'play' ? `<small>${turn === ctx.view ? esc(t('gm.bt.yourLead')) : esc(t('gm.bt.leads').replace('{n}', ctx.seatName(turn)))}</small>` : ''}</div>` : '');
    let act = '';
    if (myTurn && s.phase === 'bid') {
      const cur = Math.max(0, ...(s.bids.filter((x) => x !== null) as number[]));
      const from = Math.max(5, cur + 1);
      act = `<div class="bt-act"><b>${esc(t('gm.bt.yourBid'))}</b> ${Array.from({ length: 14 - from }, (_, k) => `<button class="btn btn-sm btn-ghost" data-bid="${from + k}">${from + k}</button>`).join('')}
        <button class="btn btn-sm btn-primary" data-bid="0">${esc(t('gm.bt.pass'))}</button></div>`;
    } else if (myTurn && s.phase === 'trump') {
      act = `<div class="bt-act"><b>${esc(t('gm.bt.pickTrump'))}</b> ${[...ORDER].map((x) => `<button class="btn btn-ghost suit ${x === 'H' || x === 'D' ? 'red' : ''}" data-trump="${x}">${SUIT[x]}</button>`).join('')}</div>`;
    } else if (s.phase === 'roundEnd' && s.roundPts) {
      act = `<div class="bt-act">${esc(t('gm.bt.roundEnd'))}: ${s.roundPts.map((p, i) => `${esc(ctx.seatName(i))} <b>${p > 0 ? '+' : ''}${p}</b>`).join(' · ')}</div>`;
    }
    const table = `<table class="bt-tot"><tr>${[0, 1, 2, 3].map((i) => `<th>${esc(ctx.seatName(i))}</th>`).join('')}</tr><tr>${s.totals.map((x) => `<td>${x}</td>`).join('')}</tr></table>`;
    ctx.el.innerHTML = `<div class="btw"><div class="ctable batak felt">${s.trump ? `<div class="trump-badge ${s.trump === 'H' || s.trump === 'D' ? 'red' : ''}">${esc(t('gm.bt.trump'))} <b>${SUIT[s.trump]}</b></div>` : ''}${seatsHtml}<div class="center">${center}</div></div>${act}
      <div class="myhand ${turn === ctx.view && playing ? 'turn' : ''}">${hand.map((c) => cardHtml(c, legal.has(c) ? 'data-ok' : (myTurn && s.phase === 'play' ? 'disabled' : ''))).join('')}</div>
      <div class="muted small center">${esc(ctx.seatName(ctx.view))}${s.bids[ctx.view] != null ? ` · ${s.bids[ctx.view] ? t('gm.bt.bid') + ' ' + s.bids[ctx.view] : t('gm.bt.pass')}` : ''}${s.phase === 'play' ? ` · ${s.tricks[ctx.view]} ${esc(t('gm.bt.tricks'))}` : ''}</div>${table}</div>`;
    if (s.phase === 'roundEnd' && ctx.controls(turn)) nextRound(ctx, s);
    if (!myTurn) return;
    const playCard = async (card: string) => { bsel = ''; try { await doPlay(ctx, s, turn, card); } catch (err) { ctx.toast(gameErr(err), 'err'); } };
    if (bsel && !legal.has(bsel)) bsel = '';
    if (bsel) {
      ctx.el.querySelector(`.myhand [data-card="${bsel}"]`)?.classList.add('sel');
      ctx.el.querySelector('.myhand')!.insertAdjacentHTML('beforebegin', `<div class="bt-play"><button class="btn btn-primary" data-playsel>✓ ${esc(t('gm.bt.playSel'))}</button><span class="muted small">${esc(t('gm.bt.tapAgain'))}</span></div>`);
      ctx.el.querySelector('[data-playsel]')!.addEventListener('click', () => playCard(bsel));
    }
    const root = ctx.el.firstElementChild as HTMLElement;
    enableDrag(root, { handle: '.myhand [data-ok]', target: '.ctable',
      onTap: (c) => { const card = c.dataset.card!; if (bsel === card) return void playCard(card); bsel = card; batak.render(ctx); },
      onDrop: (c, dst) => { if (dst) playCard(c.dataset.card!); } });
    root.addEventListener('click', async (e) => {
      const el = e.target as HTMLElement;
      const b = el.closest<HTMLElement>('[data-bid]'); const tr = el.closest<HTMLElement>('[data-trump]');
      try {
        if (b) await doBid(ctx, s, turn, Number(b.dataset.bid));
        else if (tr) await doTrump(ctx, s, tr.dataset.trump!);
      } catch (err) { ctx.toast(gameErr(err), 'err'); }
    });
  },
  async bot(ctx, seat) {
    const s = fix(ctx.room.state as BS, ctx);
    const h = ctx.hands[seat] ?? [];
    if (s.phase === 'roundEnd') return nextRound(ctx, s);
    if (s.phase === 'over') return;
    if (s.phase === 'bid') {
      const cur = Math.max(0, ...(s.bids.filter((x) => x !== null) as number[]));
      const est = Math.floor(estimate(h, bestTrump(h)) + 0.3);
      const want = Math.max(5, cur + 1);
      return void doBid(ctx, s, seat, est >= want ? want : 0);
    }
    if (s.phase === 'trump') return void doTrump(ctx, s, bestTrump(h));
    if (!s.trick.length && s.lastTrick?.length) await new Promise((r) => setTimeout(r, 2200));   // el alındı yazısı görünsün
    const L = legalCards(h, s);
    let pick: string;
    if (!s.trick.length) {
      const aces = L.filter((c) => val(c) === 14 && suit(c) !== s.trump);
      pick = aces[0] ?? [...L].sort((a, b) => val(a) - val(b))[0];
    } else {
      const wins = L.filter((c) => winner([...s.trick, { s: seat, c }], s.trump) === seat).sort((a, b) => val(a) - val(b));
      pick = wins[0] ?? [...L].sort((a, b) => (suit(a) === s.trump ? 20 : 0) + val(a) - ((suit(b) === s.trump ? 20 : 0) + val(b)))[0];
    }
    await doPlay(ctx, s, seat, pick);
  },
};

const isBot = (ctx: Ctx, seat: number) => { const p = ctx.players.find((x) => x.seat === seat); return !!p && (p.is_bot || p.left_game); };
/** İlk dağıtımda dağıtan: ihaleye ilk başlayanın solundaki (dağıtan en son söyler) */
function fix(s: BS, ctx: Ctx): BS { return s.dealer === -1 || s.dealer === undefined ? { ...s, dealer: (ctx.room.turn + 3) % 4 } : s; }
