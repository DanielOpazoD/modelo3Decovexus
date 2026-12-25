import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, expect, it } from 'vitest';
import { HALF } from '../anatomy/halfFloat';
import type { Vec3 } from '../core/vec3';
import fixture from './fixtures/s0028-fat-r1.json';
import { S0028_BUNDLE as B, installAnatomyBundle } from './support/legacyPerson/anatomyBundle';
import { s0028CompatibleFat, s0028FatPages, setS0028Solids } from './support/legacyPerson/s0028Solids';

const gz = readFileSync('src/anatomy/s0028/annotation-capacity.gzip.bin');
const raw = () => new Uint8Array(gunzipSync(gz)).buffer;
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
beforeAll(() => {
  installAnatomyBundle(B);
  setS0028Solids(raw());
});

it('el bloque P3 va tras el derivado P2 final, sin tocar su payload ni su bloque E', () => {
  const S = B.solids,
    r = new Uint8Array(raw());
  // r1 escribía en 4096 + 757.844: el sitio del bloque derivado E+rampas de P2 final.
  expect(S.offsetBytes).toBe(B.wallDerived.offsetBytes + B.wallDerived.bytes);
  expect(S.offsetBytes + S.encodedBytes + S.pageTableBytes).toBeLessThanOrEqual(344 * 256 * 8 * 3);
  expect(sha(r.subarray(4096, 4096 + B.wall.payloadBytes))).toBe(B.wall.payloadSha256);
  expect(sha(r.subarray(4096 + B.wallDerived.offsetBytes, 4096 + S.offsetBytes))).toBe(B.wallDerived.sha256);
  expect(sha(r.subarray(4096 + S.offsetBytes, 4096 + S.offsetBytes + S.encodedBytes))).toBe(S.sha256);
  const header = JSON.parse(new TextDecoder().decode(r.subarray(8, 8 + new DataView(r.buffer).getUint32(4, true)))) as {
    parts: { name: string; payloadBytes?: number; derivedBytes?: number; p3Bytes?: number }[];
  };
  const wall = header.parts.find((p) => p.name === 'wall');
  expect([wall?.payloadBytes, wall?.derivedBytes, wall?.p3Bytes]).toEqual([757844, 371412, S.encodedBytes + S.pageTableBytes]);
});

it('reproduce los recuentos D de r1 y su fixture fuente bit a bit (grasa, no grasa y envolvente renal U), salvo dentro de la pared', () => {
  const words = new Uint16Array(raw(), 4096 + B.solids.offsetBytes, B.solids.byteCount);
  const counts = B.solids.boxes.map((b) => {
    let n = 0;
    for (let i = b.byteOffset; i < b.byteOffset + b.byteLength; i++) for (let k = HALF[words[i]]; k; k >>= 1) n += k & 1;
    return n;
  });
  expect([fixture.counts.right, fixture.counts.left]).toEqual([106839, 122583]);
  // La decisión 559 quita la grasa que quedaba dentro de la pared, donde los dos dueños chocaban (que esos vóxeles son pared lo comprueba
  // `s0028SolidsClassify.test.ts`). Con el reborde costal adelgazado la pared ocupa 80 vóxeles menos.
  expect(counts).toEqual([101897, 113595]);
  let removed = 0;
  // Centro del vóxel en el marco de su caja (el punto redondeado a 1e-6 mm del fixture podría caer fuera de una cara).
  for (const row of fixture.rows) {
    const box = B.solids.boxes.find((b) => b.side === row.side)!;
    const p = box.originMm.map((o, k) => o + 1.5 * row.index[k]) as Vec3;
    expect(Math.max(...p.map((v, k) => Math.abs(v - row.pointLASmm[k])))).toBeLessThan(1e-5);
    const now = s0028CompatibleFat(p);
    if (row.fat && now === false) removed++;
    else expect(now, JSON.stringify(row)).toBe(row.fat);
  }
  expect(removed).toBeLessThan(0.1 * fixture.rows.length);
  // Fuera de ambas cajas la grasa no está evaluada: null, no «sin grasa».
  expect(s0028CompatibleFat([0, 120, 40])).toBeNull();
});

it('rechaza un byte no entero, fuera de 0…255, relleno no nulo o una reserva de otro tamaño', () => {
  const at = 4096 + B.solids.offsetBytes;
  const corrupt = (word: number, value: number) => {
    const r = raw();
    new Uint16Array(r, at, B.solids.encodedBytes / 2)[word] = value;
    return r;
  };
  expect(() => setS0028Solids(corrupt(17, 0x3c01))).toThrow(/corrupta/); // 1,0009765625
  expect(() => setS0028Solids(corrupt(17, 0x5c00))).toThrow(/corrupta/); // 256
  expect(() => setS0028Solids(corrupt(17, 0xbc00))).toThrow(/corrupta/); // −1
  expect(() => setS0028Solids(corrupt(B.solids.byteCount + 3, 0x3c00))).toThrow(/corrupta/);
  expect(() => setS0028Solids(new ArrayBuffer(B.capacity.rawBytes - 2))).toThrow(/incompleto/);
  setS0028Solids(raw());
});

it('la tabla de páginas que la GPU lleva como constante es la de la reserva verificada (r3)', () => {
  const table = new Uint16Array(raw(), 4096 + B.solids.offsetBytes + B.solids.encodedBytes, B.solids.pageTableBytes / 2);
  expect(s0028FatPages().flat()).toEqual([...table]);
  expect(s0028FatPages()[0]).toEqual([0, 128, 248]);
  // Una página movida en la reserva (o un descriptor distinto) ya no carga: la GPU leería otro sitio del atlas.
  const r = raw();
  new Uint16Array(r, 4096 + B.solids.offsetBytes + B.solids.encodedBytes, 3)[2] += 1;
  expect(() => setS0028Solids(r)).toThrow(/Tabla de páginas/);
  setS0028Solids(raw());
});

it('la grasa del abdomen a 3 mm va tras el bloque P3, dentro de la reserva de pared, sin tocar lo anterior (decisión 343)', () => {
  const S = B.solids,
    F = B.wideFat,
    r = new Uint8Array(raw());
  expect(F.offsetBytes).toBe(S.offsetBytes + S.encodedBytes + S.pageTableBytes);
  expect(F.encodedBytes).toBe(Math.ceil(F.byteCount / 2048) * 4096);
  expect(F.offsetBytes + F.encodedBytes).toBeLessThanOrEqual(344 * 256 * 8 * 3);
  expect(F.byteCount).toBe(Math.ceil((F.dimensions[0] * F.dimensions[1] * F.dimensions[2]) / 8));
  // Los bytes de la reserva son los del generador: mismo hash que el `wide-fat.bin` del TAC, y relleno nulo.
  const words = new Uint16Array(r.buffer, 4096 + F.offsetBytes, F.encodedBytes / 2);
  const bytes = Uint8Array.from(words.subarray(0, F.byteCount), (w) => HALF[w]);
  expect(sha(bytes)).toBe(F.sha256);
  expect(words.subarray(F.byteCount).every((w) => w === 0)).toBe(true);
  let fat = 0;
  for (const b of bytes) for (let k = b; k; k >>= 1) fat += k & 1;
  expect(fat).toBe(F.fatCells);
  const header = JSON.parse(new TextDecoder().decode(r.subarray(8, 8 + new DataView(r.buffer).getUint32(4, true)))) as {
    parts: { name: string; wideFatBytes?: number }[];
  };
  expect(header.parts.find((p) => p.name === 'wall')?.wideFatBytes).toBe(F.encodedBytes);
});
