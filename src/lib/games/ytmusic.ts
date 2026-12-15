// Masa müziği: YouTube'un resmi gömülü oynatıcısı (IFrame Player API). Siteye dosya yüklenmez.
// Oynatıcı küçük ama görünür kalır (YouTube kuralı). Ses seviyesi/kapatma her oyuncunun kendi cihazında.

export function parseYt(s: string): string {
  s = s.trim(); if (!s) return '';
  try {
    const u = new URL(s.startsWith('http') ? s : 'https://' + s);
    const list = u.searchParams.get('list');
    let v = u.searchParams.get('v') || '';
    if (/youtu\.be$/.test(u.hostname)) v = u.pathname.slice(1, 12);
    const m = u.pathname.match(/\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/); if (m) v = m[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(v)) return 'v:' + v;
    if (list && /^[A-Za-z0-9_-]{10,64}$/.test(list)) return 'l:' + list;
  } catch { /* link değil */ }
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return 'v:' + s;
  return '';
}

export const getVol = () => Math.min(100, Math.max(0, Number(localStorage.getItem('ks-mvol') ?? '50')));
export const isMuted = () => localStorage.getItem('ks-mmute') === '1';

let apiP: Promise<void> | null = null;
function api(): Promise<void> {
  if ((window as any).YT?.Player) return Promise.resolve();
  if (!apiP) apiP = new Promise((res) => {
    (window as any).onYouTubeIframeAPIReady = () => res();
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
  });
  return apiP;
}

let player: any = null; let cur = ''; let box: HTMLElement | null = null;
let onErr: (code: number) => void = () => {};

export function applyVol() {
  if (!player?.setVolume) return;
  player.setVolume(getVol());
  if (isMuted()) player.mute(); else player.unMute();
}
export function setVol(v: number) { localStorage.setItem('ks-mvol', String(v)); applyVol(); }
export function setMuted(m: boolean) { localStorage.setItem('ks-mmute', m ? '1' : '0'); applyVol(); if (!m) player?.playVideo?.(); }
export const current = () => cur;

/** music: 'v:id' | 'l:id' | ''. at: başlama zamanı (herkes aşağı yukarı aynı yerden dinlesin) */
export async function sync(music: string, at: number, err: (code: number) => void) {
  onErr = err;
  if (music === cur) return;
  cur = music;
  if (!music) { try { player?.destroy?.(); } catch { /* yok */ } player = null; box?.remove(); box = null; return; }
  await api();
  if (cur !== music) return;
  try { player?.destroy?.(); } catch { /* yok */ }
  box?.remove();
  box = document.createElement('div'); box.className = 'yt-box';
  box.innerHTML = '<div id="yt-pl"></div>';
  document.body.appendChild(box);
  const [kind, id] = [music.slice(0, 1), music.slice(2)];
  const YT = (window as any).YT;
  player = new YT.Player('yt-pl', {
    width: 200, height: 113,
    playerVars: { autoplay: 1, playsinline: 1, rel: 0, loop: 1, ...(kind === 'l' ? { listType: 'playlist', list: id } : { playlist: id }) },
    ...(kind === 'v' ? { videoId: id } : {}),
    events: {
      onReady: (e: any) => {
        applyVol();
        const d = e.target.getDuration?.() || 0;
        const off = (Date.now() - at) / 1000;
        if (kind === 'v' && d > 0 && off > 2) e.target.seekTo(off % d, true);
        e.target.playVideo();
      },
      onError: (e: any) => onErr(e.data),
    },
  });
}
/** Tarayıcı sesli otomatik oynatmayı engellerse, ilk dokunuşta başlat */
export function kick() { if (player?.getPlayerState && player.getPlayerState() !== 1 && !isMuted()) player.playVideo(); }
