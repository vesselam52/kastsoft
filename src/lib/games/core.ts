// Oyun odası ortak altyapısı: oda durumu, canlı güncelleme, botlar, süre aşımı
import { gameSb } from '../supabase';
import { t } from '../lang';
import type { Me } from '../social';

export interface Room {
  id: string; game: string; code: string; host: string | null; is_private: boolean; status: 'waiting' | 'playing' | 'finished';
  settings: any; state: any; turn: number; version: number; result: any; updated_at: string; created_at: string;
}
export interface Player {
  seat: number; user_id: string | null; is_bot: boolean; left_game: boolean; bot_owner: string | null; score: number;
  username?: string; display_name?: string | null; avatar_url?: string | null; is_verified?: boolean; gold?: boolean;
}
export interface GameDef { slug: string; name: Record<string, string>; icon: string; seats: number; bots: boolean; turn_seconds: number }

export interface Ctx {
  room: Room; players: Player[]; game: GameDef; me: Me; mySeat: number | null; n: number;
  hands: Record<number, string[]>; counts: Record<number, number>;
  el: HTMLElement;
  controls(seat: number): boolean;
  seatName(seat: number): string;
  rel(seat: number): number;                 // 0 = alt (ben), sonra saat yönünün tersine
  move(state: any, next: number, played?: string[], finish?: Finish[] | null, scores?: { seat: number; score: number }[] | null): Promise<boolean>;
  rpc(fn: string, args: Record<string, unknown>): Promise<any>;
  redeal(state: any, next: number): Promise<boolean>;
  toast(msg: string, kind?: 'ok' | 'err'): void;
  view: number;                              // ekrandaki bakış açısı koltuğu
}
export interface Finish { seat: number; result: 'win' | 'loss' | 'draw'; points: number }
export interface Engine {
  init(n: number, settings: any): any;       // başlangıç açık durumu
  render(ctx: Ctx): void;
  bot(ctx: Ctx, seat: number): Promise<void>;
  status?(ctx: Ctx): string;                 // üstte gösterilen kısa durum metni
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

export function gameErr(e: any): string {
  const m = String(e?.message || e || '');
  const k = ['STALE', 'NOT_YOUR_TURN', 'FULL', 'STARTED', 'NO_ROOM', 'NOT_FULL', 'BLOCKED', 'FORBIDDEN', 'DECK_EMPTY', 'NO_BOTS', 'NOT_IN_HAND'].find((x) => m.includes(x));
  return k ? t('gm.err.' + k) : m || t('soc.err.generic');
}

/** Oda denetleyicisi */
export class RoomCtl {
  room!: Room; players: Player[] = []; game!: GameDef;
  hands: Record<number, string[]> = {}; counts: Record<number, number> = {};
  private busy = false; private botVer = -1; private takeVer = -1;
  onChange: () => void = () => {};
  constructor(public id: string, public me: Me) {}
  get c() { return gameSb()!; }

  async load() {
    const c = this.c;
    const [{ data: r, error }, { data: ps }] = await Promise.all([
      c.from('game_rooms').select('*').eq('id', this.id).maybeSingle(),
      c.from('game_players').select('*').eq('room_id', this.id).order('seat'),
    ]);
    if (error) throw error;
    if (!r) throw new Error('NO_ROOM');
    this.room = r as Room;
    if (!this.game || this.game.slug !== r.game) this.game = (await c.from('games').select('*').eq('slug', r.game).single()).data as GameDef;
    const ids = (ps ?? []).map((p: any) => p.user_id).filter(Boolean);
    const { data: pr } = ids.length ? await c.from('pub_profiles').select('id, username, display_name, avatar_url, is_verified, gold').in('id', ids) : { data: [] as any[] };
    const by = Object.fromEntries((pr ?? []).map((p: any) => [p.id, p]));
    this.players = (ps ?? []).map((p: any) => ({ ...p, ...(by[p.user_id] ?? {}), id: undefined }));
    if (this.room.status !== 'waiting') {
      const [{ data: hs }, { data: cs }] = await Promise.all([c.rpc('my_hands', { r: this.id }), c.rpc('hand_counts', { r: this.id })]);
      this.hands = Object.fromEntries((hs ?? []).map((h: any) => [h.seat, h.hand ?? []]));
      this.counts = Object.fromEntries((cs ?? []).map((h: any) => [h.seat, h.n]));
    } else { this.hands = {}; this.counts = {}; }
  }

  mySeat(): number | null { return this.players.find((p) => p.user_id === this.me.id)?.seat ?? null; }
  controls(seat: number) {
    const p = this.players.find((x) => x.seat === seat); if (!p) return false;
    return (p.user_id === this.me.id && !p.left_game && !p.is_bot) || ((p.is_bot || p.left_game) && p.bot_owner === this.me.id);
  }
  seatName(seat: number) {
    const p = this.players.find((x) => x.seat === seat);
    if (!p) return '—';
    if (p.is_bot) return `🤖 ${t('gm.bot')} ${seat + 1}`;
    return (p.display_name || p.username || '?') + (p.left_game ? ' (🤖)' : '');
  }

  /** Değişiklik oldu mu? (hafif yoklama) */
  async poll() {
    const { data } = await this.c.from('game_rooms').select('version').eq('id', this.id).maybeSingle();
    if (!data) return this.refresh();
    if (data.version !== this.room?.version) await this.refresh();
  }
  private loading = false; private again = false;
  /** Yeniden yükle. Yükleme sürerken gelen istekler birleştirilir; takılan istek 10 sn'de bırakılır. */
  async refresh() {
    if (this.loading) { this.again = true; return; }
    this.loading = true;
    try {
      do {
        this.again = false;
        await Promise.race([this.load(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))]);
        this.onChange();
      } while (this.again);
    } catch (e) { console.warn(e); }
    finally { this.loading = false; }
  }

  async move(state: any, next: number, played: string[] = [], finish: Finish[] | null = null, scores: any = null) {
    if (this.busy) return false;
    this.busy = true;
    try {
      const { error } = await this.c.rpc('game_move', { r: this.id, ver: this.room.version, new_state: state, next_turn: next, played, finish, scores });
      if (error) throw error;
      return true;
    } catch (e) { if (!String((e as any)?.message).includes('STALE')) throw e; return false; }
    finally { this.busy = false; await this.refresh(); }
  }
  async rpc(fn: string, args: Record<string, unknown>) {
    const { data, error } = await this.c.rpc(fn, { r: this.id, ver: this.room.version, ...args });
    if (error) { await this.refresh(); throw error; }
    await this.refresh();
    return data;
  }
  async redeal(state: any, next: number) {
    const { error } = await this.c.rpc('game_redeal', { r: this.id, ver: this.room.version, init: state, next_turn: next });
    await this.refresh();
    if (error && !error.message.includes('STALE')) throw error;
    return !error;
  }

  /** Sırası gelen koltuk bot ise ve onu ben oynatıyorsam oyna */
  async runBots(engine: Engine, ctx: () => Ctx) {
    const r = this.room;
    if (r.status !== 'playing' || !this.controls(r.turn)) return;
    const p = this.players.find((x) => x.seat === r.turn);
    if (!p || !(p.is_bot || p.left_game)) return;
    if (this.botVer === r.version) return;
    this.botVer = r.version;
    await sleep(700 + Math.random() * 700);
    if (this.room.version !== r.version) return;
    try { await engine.bot(ctx(), r.turn); } catch (e) { console.warn('bot', e); this.botVer = -1; await this.refresh(); }
  }

  /** Sırası gelen oyuncu uzun süre oynamazsa yerine bot geçir */
  async checkTimeout() {
    const r = this.room;
    if (!r || r.status !== 'playing' || this.controls(r.turn) || this.mySeat() == null) return;
    const p = this.players.find((x) => x.seat === r.turn);
    const idle = (Date.now() - new Date(r.updated_at).getTime()) / 1000;
    const limit = p && (p.is_bot || p.left_game) ? 20 : this.game.turn_seconds + 15;
    if (idle < limit || this.takeVer === r.version) return;
    this.takeVer = r.version;
    const { data } = await this.c.rpc('game_takeover', { r: this.id });
    if (data) await this.refresh();
  }
}

// ─── Ortak görsel parçalar ───────────────────────────────────────────────
export const SUIT: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const RANK: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const cardHtml = (c: string, attrs = '') => {
  const s = c[0], v = Number(c.slice(1));
  const r = RANK[v] ?? v; const su = SUIT[s];
  const face = v >= 11 && v <= 13 ? `<b class="face">${({ 11: '♞', 12: '♛', 13: '♚' } as Record<number, string>)[v]}</b>` : `<b class="pip">${su}</b>`;
  return `<button class="pcard ${s === 'H' || s === 'D' ? 'red' : ''}" data-card="${c}" ${attrs}><span class="cn tl">${r}<i>${su}</i></span>${face}<span class="cn br">${r}<i>${su}</i></span></button>`;
};
export const cardBack = () => '<span class="pcard back"></span>';
