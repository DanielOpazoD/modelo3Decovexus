import { beforeAll, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { heartBeatOf, heartChambers } from '../anatomy/organs/heart';
import { S0028_HEART } from '../anatomy/people/s0028/cpu';
import { Tissue } from '../anatomy/tissues';
import type { Vec3 } from '../core/vec3';
import { BASELINE_CALIBER } from './support/legacyPerson/scene';

let person: ReturnType<typeof loadS0028>;
beforeAll(() => {
  person = loadS0028();
}, 60000);

it('s0028: su máscara cardíaca es sangre en cuatro cavidades y miocardio, sin «mediastino» ni pulmón dentro (decisión 356)', () => {
  const { scene } = person,
    heart = (p: Vec3) => scene.person.cpu.regional!.s0028SourceValue(p, 'heart').d;
  const count = { blood: 0, muscle: 0, other: 0 },
    chambers = [0, 0, 0, 0];
  for (let z = -16; z <= 104; z += 4)
    for (let y = -32; y <= 73; y += 4)
      for (let x = -47; x <= 84; x += 4) {
        const p: Vec3 = [x + 0.3, y + 0.2, z + 0.1];
        // Lejos del borde de la máscara y fuera del pulmón, que gana antes.
        if (heart(p) > -3 || scene.person.cpu.regional!.s0028SourceValue(p, 'lung').d < 0) continue;
        const c = scene.classify(p, BASELINE_CALIBER);
        if (c.vessel) continue;
        if (c.tissue === Tissue.Blood) {
          count.blood++;
          const d = heartChambers(p, scene.person.cpu);
          chambers[d.indexOf(Math.min(...d))]++;
        } else if (c.tissue === Tissue.Myocardium) count.muscle++;
        else count.other++;
      }
  expect(count.other).toBe(0);
  // Las cuatro cavidades están dentro de su máscara: VI, VD, AD y AI con sangre.
  for (const n of chambers) expect(n).toBeGreaterThan(100);
  // En su TAC la sangre realzada ocupa el 68 % de la máscara: el esquema encajado no debe quedarse en paredes gruesas ni en una
  // sola bolsa de sangre.
  const fraction = count.blood / (count.blood + count.muscle);
  expect(fraction).toBeGreaterThan(0.45);
  expect(fraction).toBeLessThan(0.8);
});

it('s0028: la cava llega a la aurícula derecha sin tapón: su eje es sangre hasta el final y acaba dentro de la cavidad', () => {
  const { scene } = person;
  for (const id of ['ivcInfra', 'ivcSupra'] as const) {
    const nodes = scene.vesselById.get(id)!.tube.nodes;
    for (let i = 0; i + 1 < nodes.length; i++)
      for (let k = 0; k <= 4; k++) {
        const p = nodes[i].p.map((v, j) => v + ((nodes[i + 1].p[j] - v) * k) / 4) as Vec3;
        if (p[2] < -40) continue;
        expect(scene.classify(p, BASELINE_CALIBER).tissue, `${id} ${p.map((v) => v.toFixed(0)).join(',')}`).toBe(Tissue.Blood);
      }
  }
  const end = scene.vesselById.get('ivcSupra')!.tube.nodes.at(-1)!.p;
  // El extremo del tubo está dentro de la cavidad de la AD (índice 2), y sobre él sigue habiendo sangre de la aurícula.
  expect(heartChambers(end, scene.person.cpu)[2]).toBeLessThan(0);
  // 12 mm por encima, a 8 mm del contorno: sangre. A 20 mm quedan menos de 4 mm de contorno (alisado, decisión 537), que ya es
  // pared libre de la aurícula (decisión 369), no un tapón: el paso desde la cava sigue abierto.
  expect(scene.classify([end[0] - 4, end[1] + 5.3, end[2] + 12], BASELINE_CALIBER)).toMatchObject({ tissue: Tissue.Blood, vessel: null });
  expect(scene.classify([end[0] - 6.7, end[1] + 8.8, end[2] + 20], BASELINE_CALIBER).tissue).toBe(Tissue.Myocardium);
  // La forma es la de esta persona, no la del esquema.
  expect(scene.person.cpu.heart).toBe(S0028_HEART);
});

it('s0028: la cava dilatada deja libres el tabique y la luz de la aurícula izquierda vistos en subxifoidea', () => {
  const { scene } = person;
  const ref = scene.vesselById.get('ivcSupra')!.refRadius;
  // Luz de la aurícula izquierda en la toma subxifoidea del caso grave (cuadro 130 del latido 33).
  const leftAtrium: Vec3 = [-10.5, -1.28, 34.48];
  for (const lv of [0, 0.5, 1]) {
    const caliber = {
      ...BASELINE_CALIBER,
      radiusScale: (id: Parameters<typeof BASELINE_CALIBER.radiusScale>[0]) =>
        id === 'ivcInfra' ? 15.58 / ref : id === 'ivcSupra' ? 13.55 / ref : 1,
      ivcApScale: 0.98,
      ivcSupraApScale: 1,
      heartBeat: heartBeatOf({ lv, rv: 0.35 * lv }),
    };
    expect(scene.classify(leftAtrium, caliber)).toMatchObject({ tissue: Tissue.Blood, vessel: null });
    // En cada corte, lo más cerca que quedan la sangre de la cava o la aurícula derecha y la de la izquierda: el tabique, de 4 mm.
    for (let z = 26; z <= 44; z += 6) {
      const right: number[][] = [],
        left: number[][] = [];
      for (let x = -40; x <= 20; x++)
        for (let y = -20; y <= 30; y++) {
          const c = scene.classify([x, y, z], caliber);
          if (c.tissue !== Tissue.Blood) continue;
          const [lvD, , , laD] = heartChambers([x, y, z], scene.person.cpu, caliber.heartBeat);
          (!c.vessel && Math.min(lvD, laD) < 0 ? left : right).push([x, y]);
        }
      expect(Math.min(right.length, left.length), `z ${z}`).toBeGreaterThan(100);
      const septum = Math.min(...right.map(([x, y]) => Math.min(...left.map(([u, v]) => Math.hypot(x - u, y - v)))));
      expect(septum, `tabique a z ${z}`).toBeGreaterThanOrEqual(4);
    }
  }
});

it('s0028: la pared lateral de la aurícula derecha se desplaza al llenarse y la boca de la cava sigue abierta', () => {
  const { scene } = person;
  const cpu = scene.person.cpu;
  const relaxed = heartBeatOf({ lv: 1, rv: 1 });
  const contracted = heartBeatOf({ lv: 0, rv: 0 });
  const freeWall: Vec3 = [-44, 27, 32];
  expect(heartChambers(freeWall, cpu, relaxed)[2]).toBeLessThan(0);
  expect(heartChambers(freeWall, cpu, contracted)[2]).toBeGreaterThan(0);
  const mouth = scene.vesselById.get('ivcSupra')!.tube.nodes.at(-1)!.p;
  for (const heartBeat of [relaxed, contracted]) {
    expect(scene.classify(mouth, { ...BASELINE_CALIBER, heartBeat }).tissue).toBe(Tissue.Blood);
  }
});
