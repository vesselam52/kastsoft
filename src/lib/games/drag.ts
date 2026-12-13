// Fare ve dokunmatikte çalışan sürükle-bırak. Kısa dokunuş "tıklama" sayılır.
export interface DragOpts {
  /** Sürüklenebilir öğe seçicisi (ör. '[data-slot] .tile') */
  handle: string;
  /** Bırakılabilecek hedef seçicisi */
  target: string;
  onDrop(src: HTMLElement, dst: HTMLElement | null): void;
  onTap?(src: HTMLElement): void;
  /** Sürükleme sırasında hedef üstündeyken eklenecek sınıf */
  hover?: string;
}

export function enableDrag(root: HTMLElement, o: DragOpts) {
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const src = (e.target as HTMLElement).closest<HTMLElement>(o.handle);
    if (!src || !root.contains(src) || (src as HTMLButtonElement).disabled) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    const r = src.getBoundingClientRect();
    let ghost: HTMLElement | null = null; let over: HTMLElement | null = null;
    const move = (ev: PointerEvent) => {
      if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (!ghost) {
        ghost = src.cloneNode(true) as HTMLElement;
        ghost.classList.add('drag-ghost');
        Object.assign(ghost.style, { width: r.width + 'px', height: r.height + 'px' });
        document.body.appendChild(ghost);
        src.classList.add('dragging');
      }
      ghost.style.transform = `translate(${ev.clientX - (sx - r.left)}px, ${ev.clientY - (sy - r.top)}px) rotate(-4deg) scale(1.08)`;
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>(o.target) ?? null;
      if (under !== over) { over?.classList.remove(o.hover ?? 'drop-over'); over = under; over?.classList.add(o.hover ?? 'drop-over'); }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      over?.classList.remove(o.hover ?? 'drop-over');
      if (!ghost) { o.onTap?.(src); return; }
      ghost.remove(); src.classList.remove('dragging');
      const dst = ev.type === 'pointercancel' ? null : document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>(o.target) ?? null;
      o.onDrop(src, dst);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
}
