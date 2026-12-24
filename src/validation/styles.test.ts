import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WINDOW_GROUPS } from '../app/windowGroups';

/**
 * Invariantes de la disposición (decisión 534) que un e2e con SwiftShader no
 * puede medir con fiabilidad: la imagen se queda con todo lo que no es la columna
 * del examen, y ni medir ni plegar los ajustes le quitan sitio.
 */
const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
const rule = (selector: string): string => {
  const m = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`regla ${selector} no encontrada`);
  return m[2];
};

describe('Disposición: la imagen manda', () => {
  it('la imagen se queda con el ancho libre y el cajón de ajustes solo ocupa si se abre', () => {
    expect(rule('.app')).toMatch(/grid-template-columns:\s*var\(--rail-w\) minmax\(0, 1fr\) auto/);
    expect(rule('.center')).toMatch(/grid-column:\s*2;/);
    expect(rule('.right')).toMatch(/grid-column:\s*3;/);
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<aside class="right" id="settings"[^>]* hidden>/);
    // el torso se oculta desde los ajustes; la lista del examen no depende de él
    expect(html).toContain('aria-controls="nav-block"');
    expect(html).toContain('id="start-points"');
  });

  it('congelar no cambia el alto del espectro: la imagen no encoge al medir', () => {
    expect(css).not.toMatch(/\.frozen[^{]*\{[^}]*--(?:spectrum|ecg)-h/);
    expect(css).not.toMatch(/:not\(\.frozen\)[^{]*\{[^}]*--(?:spectrum|ecg)-h/);
    const vh = /--spectrum-h:\s*clamp\([\d.]+px, ([\d.]+)dvh/.exec(ownRule(':root'));
    expect(Number(vh![1])).toBeLessThanOrEqual(20);
  });
});

/** Declaraciones de una regla dentro de una consulta de medios (sangradas dos espacios). */
function mediaRule(query: string, selector: string): string {
  const start = css.indexOf(`@media ${query} {`);
  if (start < 0) throw new Error(`consulta ${query} no encontrada`);
  let depth = 0;
  let end = start;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const block = css.slice(start, end);
  const m = new RegExp(`\\n  ${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(block);
  if (!m) throw new Error(`regla ${selector} no encontrada en ${query}`);
  return m[1];
}
/** Declaraciones de la regla de primer nivel cuyo selector es exactamente `selector` (no una lista que lo contiene). */
function ownRule(selector: string): string {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let head = 0;
  for (let i = 0; i < flat.length; i++) {
    if (flat[i] === '{') {
      if (depth === 0 && flat.slice(head, i).trim().replace(/\s+/g, ' ') === selector) return flat.slice(i + 1, flat.indexOf('}', i));
      depth++;
    } else if (flat[i] === '}') {
      depth--;
      if (depth === 0) head = i + 1;
    }
  }
  throw new Error(`regla ${selector} no encontrada`);
}
/** Primer valor en px de una propiedad (0 sin unidad); en `padding`, el vertical. */
function px(decls: string, prop: string): number {
  const m = new RegExp(`(?:^|[;\\s])${prop}:\\s*([\\d.]+)(px)?[\\s;]`).exec(decls);
  if (!m) throw new Error(`${prop} no encontrado`);
  return Number(m[1]);
}

describe('Pasos del examen (decisión 534)', () => {
  it('cuatro pasos y sus once ventanas, con texto y área de pulsación suficientes, dejan sitio al torso en una pantalla baja', () => {
    expect(WINDOW_GROUPS).toHaveLength(4);
    expect(WINDOW_GROUPS.reduce((n, group) => n + group.windows.length, 0)).toBe(11);
    const head = px(ownRule('.step-head'), 'min-height');
    const card = px(ownRule('.win-card'), 'min-height');
    expect(head).toBeGreaterThanOrEqual(40);
    expect(card).toBeGreaterThanOrEqual(32);
    expect(px(ownRule('.win-card'), 'font-size')).toBeGreaterThanOrEqual(12);
    expect(px(ownRule('.step-value'), 'font-size')).toBeGreaterThanOrEqual(12);
    // solo el paso abierto enseña sus ventanas: cuatro cabeceras y una fila
    expect(4 * head + card + 6 + 3 * px(ownRule('.steps'), 'gap')).toBeLessThanOrEqual(210);
    // con el dedo, 44 px
    expect(mediaRule('(max-width: 1000px)', '.step-head,\n  .win-card,\n  .topbar .field select,\n  .window-bookmarks button')).toMatch(
      /min-height:\s*44px/,
    );
  });

  it('el icono activo del torso se ve más que el inactivo sobre el fondo oscuro del 3D', () => {
    const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const on = ownRule('.nav-tools .icon-btn.on');
    expect(on).toMatch(/color:\s*#84d8f3/);
    expect(on).toMatch(/background:\s*rgba\(16, 25, 31/);
    // `.icon-btn.on` va después y pesa lo mismo que `.nav-tools .icon-btn`: sin regla propia ganaba el azul de los paneles claros
    expect(flat.indexOf('.icon-btn.on,')).toBeGreaterThan(flat.indexOf('.nav-tools .icon-btn {'));
  });

  it('el texto de los pasos llega a 4,5:1 sobre el panel y sobre el tinte del paso abierto', () => {
    const root = ownRule(':root');
    const token = (name: string): string => {
      const m = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(root);
      if (!m) throw new Error(`--${name} no encontrado`);
      return m[1];
    };
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const luminance = (c: number[]) =>
      c
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((l, v, i) => l + v * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a: number[], b: number[]) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    // el paso abierto: su tinte (--accent-soft) y, en la ventana actual, el panel
    const panel = rgb(token('panel'));
    const tint = /--accent-soft:\s*rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(root)!.slice(1).map(Number);
    const soft = panel.map((v, i) => tint[3] * tint[i] + (1 - tint[3]) * v);
    for (const name of ['text', 'muted', 'accent']) expect(contrast(rgb(token(name)), panel), name).toBeGreaterThanOrEqual(4.5);
    for (const name of ['text', 'muted'])
      expect(contrast(rgb(token(name)), soft), `${name} sobre el paso abierto`).toBeGreaterThanOrEqual(4.5);
  });
});
