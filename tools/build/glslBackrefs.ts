import { GLSL_MARKERS } from '../../src/core/glslPacking';

/** Back references within one static fragment; never cross a dynamic interpolation. */
export function packBackrefs(source: string): string {
  if (source.includes('`')) throw new Error('Reserved GLSL transport marker');
  const matchWidth = 6;
  const base = GLSL_MARKERS.length;
  const seen = new Map<string, number[]>();
  let out = '';
  for (let i = 0; i < source.length;) {
    let best = 0;
    let at = 0;
    for (const j of (seen.get(source.slice(i, i + matchWidth)) ?? []).slice(-24)) {
      let n = matchWidth;
      while (n < Math.min(i - j, 256, source.length - i) && source[i + n] === source[j + n]) n++;
      if (n <= i - j && n > best) {
        best = n;
        at = j;
      }
    }
    const distance = i - at;
    const high = Math.floor((distance - 1) / base);
    // Uppercase makes the compact form unambiguous beside the original base-36 references.
    const short = best > 0 && best <= base && high < 26;
    const token = short
      ? '`' + GLSL_MARKERS[high] + GLSL_MARKERS[(distance - 1) % base] + GLSL_MARKERS[best - 1]
      : '`' + distance.toString(36) + ',' + best.toString(36) + ';';
    const count = best > token.length + (short ? 1 : 2) ? best : 1;
    out += count > 1 ? token : source[i];
    for (let k = 0; k < count; k++) {
      const key = source.slice(i + k, i + k + matchWidth);
      let entries = seen.get(key);
      if (!entries) seen.set(key, (entries = []));
      entries.push(i + k);
    }
    i += count;
  }
  return out;
}
