/** Fábricas de controles DOM mínimas, sin framework. */
export function element<K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] {
  return document.createElement(tag);
}

export function controlsById(host: HTMLElement, prefix: string) {
  return <T extends HTMLElement>(id: string) => host.querySelector<T>(`#${prefix}${id}`)!;
}

export function syncText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** Apaga un mando sin tirar el foco: mientras lo tiene va con `aria-disabled` y sigue ahí cuando vuelve a servir. */
export function setUnavailable(el: HTMLButtonElement, off: boolean): void {
  el.ariaDisabled = String(off);
  el.disabled = off && el !== document.activeElement;
}

export interface SliderSpec {
  label: string;
  /** Fijos o leídos en cada `sync()` (la escala PW los reescala con la corrección angular). */
  min: number | (() => number);
  max: number | (() => number);
  step: number;
  get: () => number;
  /** `drag`: la barra se mueve con el ratón o el dedo, no con el teclado. */
  set: (v: number, drag: boolean) => void;
  format?: (v: number) => string;
}

export interface Syncable {
  sync(): void;
}

let nextId = 0;
/** Identificador único de control, para asociar `<label for>` y `<output for>`. */
export function controlId(label: string): string {
  const slug = label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return `ctl-${slug}-${++nextId}`;
}

/** Deslizador: rótulo y valor en una fila, la barra debajo a todo el ancho. */
export function slider(parent: HTMLElement, spec: SliderSpec): Syncable {
  const row = element('div');
  row.className = 'control';
  const input = element('input');
  input.type = 'range';
  input.id = controlId(spec.label);
  input.step = String(spec.step);
  const l = element('label');
  l.htmlFor = input.id;
  l.textContent = spec.label;
  const out = element('output');
  out.htmlFor.add(input.id);
  const fmt = spec.format ?? ((v: number) => v.toFixed(0));
  const bound = (b: number | (() => number)) => String(typeof b === 'function' ? b() : b);
  const sync = () => {
    // Límites antes del valor: el navegador recorta el valor al rango vigente.
    input.min = bound(spec.min);
    input.max = bound(spec.max);
    const value = spec.get();
    input.value = String(value);
    // La lectura accesible lleva las mismas unidades que el panel (p. ej. cm aunque el mando opere en mm).
    const text = fmt(value);
    if (out.textContent !== text) {
      out.textContent = text;
      input.setAttribute('aria-valuetext', text);
    }
  };
  // `:active` no sirve para saberlo: el navegador no lo mantiene mientras el dedo arrastra
  let drag = false;
  input.onpointerdown = () => {
    drag = true;
  };
  input.onkeydown = input.onchange = () => {
    drag = false;
  };
  input.addEventListener('input', () => {
    spec.set(+input.value, drag);
    // lo alcanzado, no lo pedido: una meseta de PRF o una pose acotada no se rotulan con el valor de la barra
    sync();
  });
  row.append(l, out, input);
  parent.appendChild(row);
  sync();
  return { sync };
}

/** Botón; con `isOn` es un conmutador (clase `on` y `aria-pressed`). */
export function button(
  parent: HTMLElement,
  label: string,
  onClick: () => void,
  isOn?: () => boolean,
): Syncable & { el: HTMLButtonElement } {
  const b = element('button');
  b.type = 'button';
  b.textContent = label;
  const sync = () => {
    if (isOn) setPressed(b, isOn());
  };
  b.addEventListener('click', () => {
    onClick();
    sync();
  });
  parent.appendChild(b);
  sync();
  return { sync, el: b };
}

/** Estado de un conmutador (clase `on` y `aria-pressed`) sin tocar su rótulo ni su icono. */
export function setPressed(b: HTMLButtonElement, on: boolean): void {
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
}

export function row(parent: HTMLElement): HTMLElement {
  const r = element('div');
  r.className = 'row';
  parent.appendChild(r);
  return r;
}

/** Línea corta en gris (dato o aclaración); las explicaciones largas van al ⓘ de la sección. */
export function note(parent: HTMLElement, text = ''): HTMLElement {
  const d = element('div');
  d.className = 'note';
  d.textContent = text;
  parent.appendChild(d);
  return d;
}
