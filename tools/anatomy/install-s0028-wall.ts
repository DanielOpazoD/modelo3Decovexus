/** Instala conjuntamente la piel, su profundidad y la carta ya remapeada por s0028-paniculo.py. */
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';

const folder = process.argv[2];
if (!folder) throw new Error('Indicar el paquete exportado por s0028-paniculo.py');
const hash = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const manifest = readFileSync(resolve(folder, 'candidate-manifest.bin'));
// El exportador Python valida fuente, unidades, packing, halos y procedencia.
// Este paso exige también los bytes fijados del bundle P1 antes de sustituir sus dos activos.
const m: unknown = JSON.parse(manifest.toString());
if (
  !m ||
  typeof m !== 'object' ||
  !('wallP2Offline' in m) ||
  !('wallP2Derived' in m) ||
  !('p3Solids' in m) ||
  !('capacity' in m) ||
  !('skin' in m) ||
  !('packing' in m) ||
  !('wallIdealization' in m) ||
  !object(m.wallIdealization) ||
  m.wallIdealization.subcutaneousRemaining !== 0.75
)
  throw new Error('Paquete de pared incompleto');
const packing = m.packing;
if (
  !object(packing) ||
  packing.revision !== B.revision ||
  packing.sourcePhysicalFrameSha256 !== '2a0bba52e69f9ea82fc66355c3ec6e308f529b541182968f9b67a031872f49d1' ||
  !Array.isArray(packing.assets)
)
  throw new Error('Persona/marco P1 distintos');
const assets: unknown[] = packing.assets;
const base = 'src/anatomy/s0028';
const priorManifest = readFileSync(resolve(base, 'candidate-manifest.bin'));
if (hash(priorManifest) !== B.manifest.sha256) throw new Error('Manifiesto de partida distinto');
const prior = JSON.parse(priorManifest.toString()) as {
  packing: { assets: { name: string; fields: unknown[] }[] };
  p3Solids: Record<string, unknown>;
  skin: Record<string, unknown>;
};
function readAsset(name: string, rawBytes: number) {
  const compressed = readFileSync(resolve(folder, name));
  const raw = gunzipSync(compressed);
  if (raw.length !== rawBytes) throw new Error('Longitud distinta del atlas instalado: ' + name);
  return { pin: { rawBytes, gzipBytes: compressed.length, sha256Gzip: hash(compressed), sha256Raw: hash(raw) }, raw };
}
const abdomenFile = 'abdominal-direct.gzip.bin';
const skinFile = 'skin-polar.gzip.bin';
const { pin: abdominalPin, raw: abdominalRaw } = readAsset(abdomenFile, B.abdominal.rawBytes);
const { pin: skin, raw: skinRaw } = readAsset(skinFile, B.skin.rawBytes);
const abdominal = { textureDimensions: B.abdominal.textureDimensions, ...abdominalPin };
for (const name of ['abdominal', 'thoracic'] as const) {
  const asset = assets.find((a) => object(a) && a.name === name);
  const before = prior.packing.assets.find((a) => a.name === name);
  const pin = name === 'abdominal' ? abdominal : B.thoracic;
  if (!object(asset) || asset.sha256Raw !== pin.sha256Raw || asset.sha256Gzip !== pin.sha256Gzip || !Array.isArray(asset.fields))
    throw new Error('Atlas P1 distinto');
  if (
    !before ||
    JSON.stringify(asset.textureDimensions) !== JSON.stringify(pin.textureDimensions) ||
    JSON.stringify(asset.fields) !== JSON.stringify(before.fields)
  )
    throw new Error('Marco físico P1 distinto');
}
// En el volumen abdominal sólo puede cambiar el canal R del bloque de profundidad.
const abdomenBefore = gunzipSync(readFileSync(resolve(base, abdomenFile)));
if (hash(abdomenBefore) !== B.abdominal.sha256Raw) throw new Error('Atlas abdominal de partida distinto');
const [w, h] = B.abdominal.textureDimensions;
const [ox, oy, oz] = B.depth.offset;
const [nx, ny, nz] = B.depth.dimensions;
let checkedTo = 0;
for (let z = oz; z < oz + nz; z++)
  for (let y = oy; y < oy + ny; y++) {
    const start = 4 * ((z * h + y) * w + ox);
    if (!abdominalRaw.subarray(checkedTo, start).equals(abdomenBefore.subarray(checkedTo, start)))
      throw new Error('El ajuste cutáneo tocó otro campo del abdomen');
    checkedTo = start + 4 * nx;
    for (let at = start + 2; at < checkedTo; at += 4)
      if (abdominalRaw.readUInt16LE(at) !== abdomenBefore.readUInt16LE(at)) throw new Error('Canal vecino del abdomen alterado');
  }
if (!abdominalRaw.subarray(checkedTo).equals(abdomenBefore.subarray(checkedTo))) throw new Error('Final del atlas abdominal alterado');

const compressed = readFileSync(resolve(folder, 'annotation-capacity.gzip.bin'));
const raw = gunzipSync(compressed);
if (raw.length !== B.capacity.rawBytes || raw.toString('ascii', 0, 4) !== 'S28C') throw new Error('Reserva P1 distinta');
const capacity = { rawBytes: raw.length, gzipBytes: compressed.length, sha256Gzip: hash(compressed), sha256Raw: hash(raw) };
const manifestPin = { bytes: manifest.length, sha256: hash(manifest) };
if (
  !object(m.capacity) ||
  m.capacity.sha256 !== capacity.sha256Raw ||
  m.capacity.sha256Gzip !== capacity.sha256Gzip ||
  !object(m.skin) ||
  m.skin.sha256Raw !== skin.sha256Raw ||
  m.skin.sha256Gzip !== skin.sha256Gzip ||
  m.skin.rawBytes !== skinRaw.length ||
  m.skin.gzipBytes !== skin.gzipBytes ||
  ['dimensions', 'pitchZMm', 'originZMm', 'sourceBodySha256'].some(
    (key) => JSON.stringify(Reflect.get(m.skin as object, key)) !== JSON.stringify(prior.skin[key]),
  )
)
  throw new Error('Bytes de reserva/piel distintos del manifiesto');
const descriptor = m.wallP2Offline;
if (
  !object(descriptor) ||
  descriptor.format !== 's0028-wall-regional-v1' ||
  JSON.stringify(descriptor.dimensions) !== '[512,181]' ||
  JSON.stringify(descriptor.zMm) !== '[-210,60]' ||
  descriptor.payloadBytes !== 757844 ||
  descriptor.payloadSha256 !== hash(raw.subarray(4096, 4096 + 757844))
)
  throw new Error('Formato/payload de pared distinto');
// Bloque derivado offline (s0028-wall-derived.py): E por nodo y rampa por fila, tras el payload y del mismo payload.
const derived = m.wallP2Derived;
const derivedStart = 4096 + 757844;
if (
  !object(derived) ||
  derived.format !== 's0028-wall-derived-v1' ||
  derived.provenance !== 'E' ||
  derived.payloadSha256 !== descriptor.payloadSha256 ||
  derived.offsetBytes !== 757844 ||
  derived.bytes !== 512 * 181 * 4 + 181 * 4 ||
  derived.sha256 !== hash(raw.subarray(derivedStart, derivedStart + 371412)) ||
  !object(derived.eMap) ||
  derived.eMap.bytes !== 512 * 181 * 4 ||
  derived.eMap.radiusMm !== 12 ||
  !object(derived.ramps) ||
  derived.ramps.offsetBytes !== 757844 + 512 * 181 * 4 ||
  JSON.stringify(derived.ramps.placement) !== '[0,0,653]' ||
  JSON.stringify(derived.ramps.size) !== '[181,1,1]'
)
  throw new Error('Bloque derivado de pared distinto o de otro payload');
const capacityBefore = gunzipSync(readFileSync(resolve(base, 'annotation-capacity.gzip.bin')));
const wallEnd = derivedStart + derived.bytes;
if (hash(capacityBefore) !== B.capacity.sha256Raw || !raw.subarray(wallEnd).equals(capacityBefore.subarray(wallEnd)))
  throw new Error('El ajuste cutáneo tocó otra anotación de la reserva');
if (JSON.stringify(m.p3Solids) !== JSON.stringify({ ...prior.p3Solids, p2DerivedSha256: derived.sha256 }))
  throw new Error('La grasa profunda debe seguir referida a la carta de la misma reserva');
const descriptorPath = 'src/anatomy/people/s0028/descriptor.ts';
let pins = readFileSync(descriptorPath, 'utf8');
for (const key of ['gzipBytes', 'sha256Gzip', 'sha256Raw'] as const)
  pins = pins.replace(String(B.abdominal[key]), String(abdominal[key])).replace(String(B.skin[key]), String(skin[key]));
writeFileSync(descriptorPath, pins);
// Al navegador va lo que lee `wall.ts`; el resto está en el manifiesto y las huellas de la piel, en `descriptor.ts`. `code` se
// conserva: sus palabras («inner», «outer») reservan nombres de GLSL y, sin él, cambiarían los programas de la otra persona.
const { pitchZMm, originZMm } = m.skin;
const wall = Object.fromEntries(Object.entries(descriptor).filter(([key]) => !['unknown', 'surfaceGeometry'].includes(key)));
writeFileSync(
  'src/anatomy/s0028WallData.ts',
  '/** Generado por tools/anatomy/install-s0028-wall.ts. Candidato reemplazable; revisión pendiente. */\n' +
    'export const S0028_WALL_PACKAGE = ' +
    JSON.stringify({ capacity, manifest: manifestPin, descriptor: wall, derived, skin: { pitchZMm, originZMm } }, null, 2) +
    ' as const;\n',
);
copyFileSync(resolve(folder, 'candidate-manifest.bin'), 'src/anatomy/s0028/candidate-manifest.bin');
copyFileSync(resolve(folder, 'annotation-capacity.gzip.bin'), 'src/anatomy/s0028/annotation-capacity.gzip.bin');
copyFileSync(resolve(folder, abdomenFile), resolve(base, abdomenFile));
copyFileSync(resolve(folder, skinFile), resolve(base, skinFile));
// Las mallas de órganos conservan sus archivos. El perfil 3D de piel lee el paquete instalado.
const bundle = { ...B, abdominal, skin, capacity, manifest: manifestPin, wall, wallDerived: derived };
const path = 'src/anatomy/s0028SurfaceData.ts';
writeFileSync(
  path,
  readFileSync(path, 'utf8').replace(/sourceBundleSha256: '[a-f0-9]+'/u, `sourceBundleSha256: '${hash(JSON.stringify(bundle))}'`),
);
