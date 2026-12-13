// Satranç: kurallar (rok, geçerken alma, terfi, mat/pat), basit bot
import { enableDrag } from './drag';
import { t, esc } from '../lang';
import type { Ctx, Engine } from './core';

// Tahta: 64 karakter, indeks = satır*8 + sütun, satır 0 = 8. sıra. Büyük harf beyaz.
export interface CS { b: string; w: boolean; c: string; ep: number; h: number; last?: [number, number]; first: number; result?: string; hist?: string[] }
interface Mv { f: number; t: number; p?: string; ep?: boolean; castle?: boolean }

const START = 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR';
const isW = (x: string) => x >= 'A' && x <= 'Z';
const own = (x: string, w: boolean) => x !== '.' && isW(x) === w;
const rc = (i: number) => [i >> 3, i & 7];
const on = (r: number, f: number) => r >= 0 && r < 8 && f >= 0 && f < 8;
const DIRS: Record<string, number[][]> = {
  n: [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};
DIRS.q = [...DIRS.b, ...DIRS.r]; DIRS.k = DIRS.q;

function attacked(b: string, sq: number, byW: boolean): boolean {
  const [r, f] = rc(sq);
  // piyon
  const pr = byW ? r + 1 : r - 1;
  for (const df of [-1, 1]) if (on(pr, f + df) && b[pr * 8 + f + df] === (byW ? 'P' : 'p')) return true;
  for (const [dr, df] of DIRS.n) if (on(r + dr, f + df) && b[(r + dr) * 8 + f + df] === (byW ? 'N' : 'n')) return true;
  for (const [dr, df] of DIRS.k) if (on(r + dr, f + df) && b[(r + dr) * 8 + f + df] === (byW ? 'K' : 'k')) return true;
  for (const [ds, set] of [[DIRS.b, 'bq'], [DIRS.r, 'rq']] as [number[][], string][]) {
    for (const [dr, df] of ds) {
      let rr = r + dr, ff = f + df;
      while (on(rr, ff)) {
        const x = b[rr * 8 + ff];
        if (x !== '.') { if (isW(x) === byW && set.includes(x.toLowerCase())) return true; break; }
        rr += dr; ff += df;
      }
    }
  }
  return false;
}

function pseudo(s: CS): Mv[] {
  const out: Mv[] = []; const b = s.b; const w = s.w;
  for (let i = 0; i < 64; i++) {
    const x = b[i]; if (!own(x, w)) continue;
    const k = x.toLowerCase(); const [r, f] = rc(i);
    if (k === 'p') {
      const dir = w ? -1 : 1, start = w ? 6 : 1, last = w ? 0 : 7;
      const one = (r + dir) * 8 + f;
      const push = (to: number, extra: Partial<Mv> = {}) => {
        if ((to >> 3) === last) for (const p of 'qrbn') out.push({ f: i, t: to, p: w ? p.toUpperCase() : p, ...extra });
        else out.push({ f: i, t: to, ...extra });
      };
      if (on(r + dir, f) && b[one] === '.') {
        push(one);
        const two = (r + 2 * dir) * 8 + f;
        if (r === start && b[two] === '.') out.push({ f: i, t: two });
      }
      for (const df of [-1, 1]) {
        if (!on(r + dir, f + df)) continue;
        const to = (r + dir) * 8 + f + df;
        if (b[to] !== '.' && !own(b[to], w)) push(to);
        else if (to === s.ep) out.push({ f: i, t: to, ep: true });
      }
    } else if (k === 'n' || k === 'k') {
      for (const [dr, df] of DIRS[k]) {
        if (!on(r + dr, f + df)) continue;
        const to = (r + dr) * 8 + f + df;
        if (!own(b[to], w)) out.push({ f: i, t: to });
      }
      if (k === 'k') {
        const row = w ? 7 : 0, opp = !w;
        if (i === row * 8 + 4 && !attacked(b, i, opp)) {
          if (s.c.includes(w ? 'K' : 'k') && b[row * 8 + 5] === '.' && b[row * 8 + 6] === '.' && !attacked(b, row * 8 + 5, opp) && !attacked(b, row * 8 + 6, opp))
            out.push({ f: i, t: row * 8 + 6, castle: true });
          if (s.c.includes(w ? 'Q' : 'q') && b[row * 8 + 3] === '.' && b[row * 8 + 2] === '.' && b[row * 8 + 1] === '.' && !attacked(b, row * 8 + 3, opp) && !attacked(b, row * 8 + 2, opp))
            out.push({ f: i, t: row * 8 + 2, castle: true });
        }
      }
    } else {
      for (const [dr, df] of DIRS[k]) {
        let rr = r + dr, ff = f + df;
        while (on(rr, ff)) {
          const to = rr * 8 + ff;
          if (own(b[to], w)) break;
          out.push({ f: i, t: to });
          if (b[to] !== '.') break;
          rr += dr; ff += df;
        }
      }
    }
  }
  return out;
}

export function apply(s: CS, m: Mv): CS {
  const a = s.b.split('');
  const x = a[m.f]; const cap = a[m.t] !== '.' || m.ep;
  a[m.t] = m.p ?? x; a[m.f] = '.';
  if (m.ep) a[m.t + (s.w ? 8 : -8)] = '.';
  if (m.castle) {
    const row = m.t >> 3;
    if ((m.t & 7) === 6) { a[row * 8 + 5] = a[row * 8 + 7]; a[row * 8 + 7] = '.'; }
    else { a[row * 8 + 3] = a[row * 8]; a[row * 8] = '.'; }
  }
  let c = s.c;
  const strip = (ch: string) => { c = c.replace(ch, ''); };
  if (x === 'K') { strip('K'); strip('Q'); } if (x === 'k') { strip('k'); strip('q'); }
  for (const [sq, ch] of [[63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']] as [number, string][]) if (m.f === sq || m.t === sq) strip(ch);
  const ep = x.toLowerCase() === 'p' && Math.abs(m.t - m.f) === 16 ? (m.t + m.f) / 2 : -1;
  return { ...s, b: a.join(''), w: !s.w, c, ep, h: x.toLowerCase() === 'p' || cap ? 0 : s.h + 1, last: [m.f, m.t] };
}

export function legal(s: CS): Mv[] {
  return pseudo(s).filter((m) => { const n = apply(s, m); const k = n.b.indexOf(s.w ? 'K' : 'k'); return !attacked(n.b, k, !s.w); });
}
const inCheck = (s: CS) => attacked(s.b, s.b.indexOf(s.w ? 'K' : 'k'), !s.w);
function insufficient(b: string) {
  const p = b.replace(/[.kK]/g, '');
  return p === '' || p === 'n' || p === 'N' || p === 'b' || p === 'B';
}
/** Oyun bitti mi? 'mate' | 'stalemate' | 'draw' | '' */
export function outcome(s: CS): string {
  if (!legal(s).length) return inCheck(s) ? 'mate' : 'stalemate';
  if (s.h >= 100 || insufficient(s.b)) return 'draw';
  const pos = s.b + s.w + s.c;
  if ((s.hist ?? []).filter((x) => x === pos).length >= 3) return 'draw';
  return '';
}

// ─── Bot: 2 hamle derinlikte alfa-beta, malzeme + konum ──────────────────
const VAL: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
function evalB(b: string): number {
  let v = 0;
  for (let i = 0; i < 64; i++) {
    const x = b[i]; if (x === '.') continue;
    const [r, f] = rc(i); const k = x.toLowerCase();
    let pv = VAL[k] + (k === 'n' || k === 'b' ? 10 - (Math.abs(3.5 - r) + Math.abs(3.5 - f)) * 3 : 0);
    if (k === 'p') pv += (isW(x) ? 6 - r : r - 1) * 8;
    v += isW(x) ? pv : -pv;
  }
  return v;
}
function search(s: CS, d: number, a: number, bta: number): number {
  const ms = legal(s);
  if (!ms.length) return inCheck(s) ? -100000 - d : 0;
  if (d === 0) return (s.w ? 1 : -1) * evalB(s.b);
  ms.sort((x, y) => (s.b[y.t] !== '.' ? VAL[s.b[y.t].toLowerCase()] : 0) - (s.b[x.t] !== '.' ? VAL[s.b[x.t].toLowerCase()] : 0));
  for (const m of ms) {
    const v = -search(apply(s, m), d - 1, -bta, -a);
    if (v > a) a = v; if (a >= bta) break;
  }
  return a;
}
function bestMove(s: CS): Mv {
  const ms = legal(s); let best = ms[0], bv = -Infinity;
  for (const m of ms) {
    const v = -search(apply(s, m), 1, -Infinity, Infinity) + Math.random() * 12;
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}

// ─── Motor ───────────────────────────────────────────────────────────────
const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟\uFE0E' };
let sel = -1;

async function play(ctx: Ctx, s: CS, m: Mv) {
  const n = apply(s, m);
  n.hist = [...(s.hist ?? []), n.b + n.w + n.c].slice(-60);
  const o = outcome(n);
  const me = ctx.room.turn, other = 1 - me;
  if (o) {
    n.result = o;
    const fin = o === 'mate'
      ? [{ seat: me, result: 'win' as const, points: 0 }, { seat: other, result: 'loss' as const, points: 0 }]
      : [{ seat: me, result: 'draw' as const, points: 0 }, { seat: other, result: 'draw' as const, points: 0 }];
    return ctx.move(n, other, [], fin);
  }
  return ctx.move(n, other);
}

export const chess: Engine = {
  init: () => ({ b: START, w: true, c: 'KQkq', ep: -1, h: 0 }),
  status(ctx) {
    const s = ctx.room.state as CS;
    if (s.result === 'mate') return t('gm.ch.mate');
    if (s.result) return t('gm.ch.draw');
    return (s.w ? t('gm.ch.white') : t('gm.ch.black')) + (inCheck(s) ? ' · ' + t('gm.ch.check') : '');
  },
  render(ctx) {
    const s = ctx.room.state as CS;
    const myColorW = ctx.view === s.first;       // beyaz koltuk = ilk başlayan
    const flip = !myColorW;
    const myTurn = ctx.room.status === 'playing' && ctx.controls(ctx.room.turn) && !ctx.players.find((p) => p.seat === ctx.room.turn)?.is_bot
      && !ctx.players.find((p) => p.seat === ctx.room.turn)?.left_game;
    const ms = myTurn ? legal(s) : [];
    const targets = new Set(ms.filter((m) => m.f === sel).map((m) => m.t));
    const kIdx = inCheck(s) ? s.b.indexOf(s.w ? 'K' : 'k') : -1;
    let html = '<div class="chess' + (flip ? ' flip' : '') + '">';
    for (let k = 0; k < 64; k++) {
      const i = flip ? 63 - k : k; const [r, f] = rc(i); const x = s.b[i];
      const cls = ['sq', (r + f) % 2 ? 'dk' : 'lt', s.last?.includes(i) ? 'last' : '', i === sel ? 'sel' : '', targets.has(i) ? (x !== '.' ? 'cap' : 'dot') : '', i === kIdx ? 'chk' : ''].join(' ');
      const coord = (flip ? r === 0 : r === 7) ? `<i class="cf">${'abcdefgh'[f]}</i>` : '';
      const coordR = (flip ? f === 7 : f === 0) ? `<i class="cr">${8 - r}</i>` : '';
      html += `<button class="${cls}" data-sq="${i}">${x !== '.' ? `<span class="pc ${isW(x) ? 'w' : 'b'}">${GLYPH[x.toLowerCase()]}</span>` : ''}${coord}${coordR}</button>`;
    }
    html += '</div>';
    // alınan taşlar
    const count = (ch: string) => (START.match(new RegExp(ch, 'g'))?.length ?? 0) - (s.b.match(new RegExp(ch, 'g'))?.length ?? 0);
    const lost = (w: boolean) => 'qrbnp'.split('').map((k) => GLYPH[k].repeat(Math.max(0, count(w ? k.toUpperCase() : k)))).join('');
    html += `<div class="ch-caps"><span class="pc w">${lost(true)}</span><span class="pc b">${lost(false)}</span></div>`;
    ctx.el.innerHTML = html;
    if (!myTurn) return;
    const go = async (from: number, i: number) => {
      let m = ms.filter((x) => x.f === from && x.t === i);
      if (!m.length) { sel = own(s.b[i], s.w) ? i : -1; return chess.render(ctx); }
      if (m.length > 1) { const ch = await promoPick(ctx, s.w); m = m.filter((x) => x.p?.toLowerCase() === ch); }
      sel = -1;
      await play(ctx, s, m[0]);
    };
    enableDrag(ctx.el.querySelector<HTMLElement>('.chess')!, {
      handle: '[data-sq]', target: '[data-sq]',
      onTap: (src) => { const i = Number(src.dataset.sq); if (targets.has(i)) go(sel, i); else { sel = own(s.b[i], s.w) ? i : -1; chess.render(ctx); } },
      onDrop: (src, dst) => {
        const f = Number(src.dataset.sq); if (!own(s.b[f], s.w)) return;
        if (!dst) { sel = f; return chess.render(ctx); }
        go(f, Number(dst.dataset.sq));
      },
    });
  },
  async bot(ctx) {
    const s = ctx.room.state as CS;
    if (s.result) return;
    await play(ctx, s, bestMove(s));
  },
};

function promoPick(ctx: Ctx, w: boolean): Promise<string> {
  return new Promise((res) => {
    const box = document.createElement('div'); box.className = 'promo card';
    box.innerHTML = `<b>${esc(t('gm.ch.promote'))}</b><div>${'qrbn'.split('').map((k) => `<button data-p="${k}" class="pc ${w ? 'w' : 'b'}">${GLYPH[k]}</button>`).join('')}</div>`;
    ctx.el.appendChild(box);
    box.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-p]'); if (b) { box.remove(); res(b.dataset.p!); } });
  });
}
