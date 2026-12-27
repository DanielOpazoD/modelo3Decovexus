import { dirname, join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { GLSL_WORDS, GLSL_PHRASES, glslMarker } from '../../src/core/glslPacking';
import { findGlslTemplates, scanModule } from './glslMinify';
import { packBackrefs } from './glslBackrefs';

/** Encode static pieces only: dynamic interpolations retain their original evaluation/coercion. */
export function packGlslTemplates(code: string, id: string, root: string): string {
  const identifiers = scanModule(code).identifiers;
  let alias = '__unpackGlsl';
  while (identifiers.has(alias)) alias += '_';
  let used = false;
  let out = code;
  const words = new RegExp(`\\b(?:${GLSL_WORDS.join('|')})\\b`, 'g');
  const encodeWords = (source: string) => source.replace(words, (word) => glslMarker(GLSL_WORDS.indexOf(word)));
  const phrases = GLSL_PHRASES.map((phrase, i) => [encodeWords(phrase), glslMarker(512 + i)] as const);
  // [ESTIMADO] Vite acorta el alias a uno o dos caracteres. ${xx(...)} añade siete al literal, más uno de margen.
  const callOverhead = 8;
  for (const t of findGlslTemplates(code).reverse()) {
    const parts = t.statics.map((raw) => {
      // Preserve JS escapes literally; marker collisions remain on the ordinary path.
      if (/[\\@`'~]/.test(raw)) return raw;
      const cooked = raw.replace(/\r\n?/g, '\n');
      let packed = encodeWords(cooked);
      for (const [phrase, marker] of phrases) packed = packed.split(phrase).join(marker);
      // [ESTIMADO] Los dos bancos de frases más frecuentes usan un solo signo. Las distancias ya cuentan el código corto.
      packed = packBackrefs(packed.replaceAll('@+', "'").replaceAll('@^', '~'));
      const literal = JSON.stringify(packed);
      if (literal.length + callOverhead >= cooked.length) return raw;
      used = true;
      return '${' + alias + '(' + literal + ')}';
    });
    const content = parts.map((part, i) => part + (i < t.exprs.length ? '${' + t.exprs[i] + '}' : '')).join('');
    out = out.slice(0, t.start) + content + out.slice(t.end);
  }
  if (!used) return code;
  let path = relative(dirname(id), join(root, 'src/core/glslPacking')).replace(/\\/g, '/');
  if (!path.startsWith('.')) path = './' + path;
  return `import { unpackGlsl as ${alias} } from ${JSON.stringify(path)};\n` + out;
}

/** Last source-stage optimization, after GLSL names and bindings; source maps intentionally omitted. */
export function glslPacking(): Plugin {
  let root = process.cwd();
  return {
    name: 'glsl-lossless-packing',
    apply: 'build',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
    },
    transform(code, id) {
      const path = id.replaceAll('\\', '/');
      const own = /\/src\/.*\.ts$/.test(path) && !path.includes('/node_modules/');
      const vendor = /\/node_modules\/three\/src\/renderers\/shaders\/(?:ShaderChunk|ShaderLib)\/[^/]+\.glsl\.js$/.test(path);
      if ((!own && !vendor) || !code.includes('glsl')) return null;
      const out = packGlslTemplates(code, id, root);
      return out === code ? null : { code: out, map: null };
    },
  };
}
