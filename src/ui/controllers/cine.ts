import type { Simulator } from '../../app/simulator';
import type { Store } from '../../app/store';
import { appKey } from '../keyRouting';

/**
 * Cine (decisión 80): con la imagen congelada, el deslizador bajo la imagen, ← → (Inicio y Fin) y la rueda sobre
 * la imagen recorren los cuadros guardados (el final, el cuadro congelado). `tick` dibuja el cuadro elegido una
 * vez (o de nuevo si cambia el lienzo); `cursorT` es su instante, para el cursor de las franjas.
 */
export function bindCine(opts: {
  bar: HTMLElement;
  slider: HTMLInputElement;
  label: HTMLElement;
  mark: HTMLButtonElement;
  compare: HTMLButtonElement;
  status: HTMLElement;
  /** Recupera el foco si se oculta el cine mientras se usa uno de sus controles. */
  freezeButton: HTMLElement;
  host: HTMLElement;
  getSim: () => Simulator;
  store: Store;
}): { tick(): void; cursorT(): number | null; sync(): void } {
  const { bar, slider, label, mark, compare, status, freezeButton, host, getSim, store } = opts;
  let pos = 0,
    referenceIndex = -1,
    comparisonIndex = -1;
  const count = () => getSim().renderer.cineCount;
  const present = (drawFrame = true) => {
    const r = getSim().renderer;
    const n = count();
    if (!store.get().frozen || !n) return;
    if (drawFrame) r.showCine(pos);
    const time = (r.cineFrame(pos).t - r.cineFrame(n - 1).t).toFixed(2).replace('-', '−').replace('.', ',');
    const text = `${referenceIndex < 0 ? '' : pos === referenceIndex ? 'A · ' : 'B · '}${time} s`;
    if (label.textContent !== text) {
      label.textContent = text;
      slider.setAttribute('aria-valuetext', text);
    }
  };
  const go = (i: number, drawFrame = true) => {
    pos = Math.min(count() - 1, Math.max(0, i));
    if (referenceIndex >= 0 && pos !== referenceIndex) comparisonIndex = pos;
    compare.disabled = comparisonIndex < 0;
    const action = !compare.disabled && pos === referenceIndex ? 'Ver B' : 'Ver A';
    if (compare.textContent !== action) compare.textContent = action;
    slider.value = String(pos);
    // Present the selected acquired frame in this UI event. A pending live GPU
    // acquisition must not defer the cine's geometry/cursor to the next frame.
    present(drawFrame);
  };
  /**
   * Al congelar o descongelar (y con otro simulador o renderizador): el cine entero, en su último cuadro. Al
   * descongelar vuelve a la pantalla el cuadro congelado, sin esperar al primero en vivo.
   */
  const sync = () => {
    const frozen = store.get().frozen;
    const r = getSim().renderer;
    if (frozen) r.cineSeal();
    else r.cineExit();
    const n = count();
    const hidden = !frozen || n === 0;
    if (hidden && bar.contains(document.activeElement)) freezeButton.focus();
    referenceIndex = comparisonIndex = -1;
    status.textContent = '';
    bar.hidden = hidden;
    mark.disabled = n < 2;
    slider.max = String(Math.max(0, n - 1));
    // Freezing already displays the latest live target. Do not enqueue a
    // duplicate presentation while its acquisition fence may still be pending.
    go(n - 1, false);
  };
  store.subscribe((st, prev) => {
    if (st.frozen !== prev.frozen) sync();
  });
  mark.addEventListener('click', () => {
    referenceIndex = pos;
    comparisonIndex = -1;
    go(pos, false);
    status.textContent = 'Cuadro A marcado. Elige otro cuadro con el deslizador.';
  });
  compare.addEventListener('click', () => {
    go(pos === referenceIndex ? comparisonIndex : referenceIndex);
    status.textContent = label.textContent;
  });
  bar.addEventListener('keydown', (e) => {
    if (e.key === ' ' && (e.target === mark || e.target === compare)) e.stopPropagation();
  });
  slider.addEventListener('input', () => go(Number(slider.value)));
  window.addEventListener('keydown', (e) => {
    if (!store.get().frozen || !appKey(e)) return;
    const n = count();
    const next = e.key === 'ArrowLeft' ? pos - 1 : e.key === 'ArrowRight' ? pos + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (next === null) return;
    e.preventDefault();
    go(next);
  });
  host.addEventListener(
    'wheel',
    (e) => {
      if (!store.get().frozen) return;
      e.preventDefault();
      if (e.deltaY) go(pos + Math.sign(e.deltaY));
    },
    { passive: false },
  );
  return {
    sync,
    tick: () => present(),
    cursorT: () => (store.get().frozen ? (getSim().renderer.displayedFrame?.t ?? null) : null),
  };
}
