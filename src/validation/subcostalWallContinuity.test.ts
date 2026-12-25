import { beforeAll, expect, it } from 'vitest';
import { uncompress } from '../anatomy/compression';
import type { S0028WallSample } from '../anatomy/people/s0028/wall';
import { startPointsFor } from '../app/startPoints';
import { NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import { contactCoupling, probeContact } from '../probe/contact';
import { CONVEX_C35, pointOnLine } from '../probe/probe';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { AnatomyScene } from './support/legacyPerson/scene';

beforeAll(() => {
  loadS0028Fixture();
}, 60_000);

type S0028KnownWall = Extract<S0028WallSample, { kind: 'known' }>;

/** Nodos de la carta de la pared: 512 en φ y uno cada 1,5 mm en z, desde −210 mm. */
const CHART = { columns: 512, z0: -210, rowMm: 1.5 };
/**
 * Diferencia de profundidad de la fascia (mm) entre nodos vecinos de la carta que ya no es una pendiente, sino un escalón. El de s0028
 * está en el flanco izquierdo (φ 6,01–6,19 rad, z de −76 a −96 mm), en el paso de una costilla a la siguiente: 13–15 mm en un solo nodo.
 */
const COSTAL_STEP_MM = 4;

for (const patient of [NORMAL_ADULT, SEVERE_CONGESTION])
  it(`${patient.id}: la fascia no se repliega sobre grasa subcutánea al deslizar y girar en las trece ventanas`, () => {
    const { torso } = new AnatomyScene(patient);
    const { s0028WallAt, s0028WallSurface } = torso.person!.regional!;
    const windows = startPointsFor(torso, { person: 's0028' });
    expect(windows).toHaveLength(13);
    /** Mayor desnivel de la fascia en reposo entre los cuatro nodos de la celda; los nodos sin pared medida no cuentan. */
    const chartStep = (phi: number, z: number) => {
      const column = Math.floor((phi / (2 * Math.PI)) * CHART.columns),
        row = Math.floor((z - CHART.z0) / CHART.rowMm);
      const node = (i: number, j: number) => {
        const q = s0028WallSurface(((column + i + 1e-6) * 2 * Math.PI) / CHART.columns, CHART.z0 + (row + j + 1e-6) * CHART.rowMm);
        return q.kind === 'known' ? q.outerMm : NaN;
      };
      const [a, b, c, d] = [node(0, 0), node(1, 0), node(0, 1), node(1, 1)];
      return Math.max(...[a - b, c - d, a - c, b - d].map((v) => (Number.isNaN(v) ? 0 : Math.abs(v))));
    };
    let rays = 0;
    const relief: { ray: string; retreatMm: number }[] = [],
      costal: typeof relief = [];
    // Deslizamiento y giro alrededor de cada ventana. Sin reclasificar huesos ni vasos:
    // se examinan las superficies de la pared antes de la oclusión anatómica.
    for (const sp of windows)
      for (const dz of [-20, -10, 0, 10, 20])
        for (const dyaw of [-0.2, 0, 0.2]) {
          const contact = probeContact(
            { ...sp, z: sp.z + dz, yaw: sp.yaw + dyaw, lift: 0, tilt: sp.tilt ?? 0, rock: sp.rock ?? 0 },
            CONVEX_C35,
            torso,
          );
          for (let deg = -24; deg <= 24; deg++) {
            const theta = (deg * Math.PI) / 180;
            if (contactCoupling(contact, theta) < 0.5) continue;
            const muscle: S0028KnownWall[] = [];
            for (let r = 0; r <= contact.plateMm + 5; r += 0.25) {
              const q = s0028WallAt(uncompress(pointOnLine(contact.frame, CONVEX_C35, theta, r), contact));
              if (q?.kind !== 'known') continue;
              if (q.depthMm >= q.innerMm) break;
              if (muscle.length || q.depthMm >= q.outerMm) muscle.push(q);
            }
            if (muscle.length) rays++;
            const retreatMm = Math.max(0, ...muscle.map((q) => q.outerMm - q.depthMm));
            // La tolerancia subvoxel distingue una tangencia de una rotura
            if (retreatMm <= 0.05) continue;
            const overStep = muscle.some((q) => chartStep(q.phi, q.z) > COSTAL_STEP_MM);
            (overStep ? costal : relief).push({ ray: `${sp.id} dz ${dz} giro ${dyaw} ${deg}°`, retreatMm });
          }
        }
    const worst = (folds: typeof relief) => Math.max(0, ...folds.map((f) => f.retreatMm));
    // s0028: 8909 rayos cruzan la fascia. Fuera del escalón retroceden 3, todos en la aorta sagital, 0,68 mm como mucho: la línea
    // roza un relieve de menos de 3 mm entre nodos
    expect(rays).toBeGreaterThan(8000);
    expect(relief.length, JSON.stringify(relief)).toBeLessThanOrEqual(8);
    expect(worst(relief), JSON.stringify(relief)).toBeLessThan(1.2);
    // Sobre el escalón, 13 (12 en la esplenorrenal), 6,2 mm como mucho: la línea entra en el músculo de una costilla y sale por el
    // salto a la grasa de la siguiente. No puede pasar del propio escalón ni extenderse a más rayos
    expect(costal.length, JSON.stringify(costal)).toBeLessThanOrEqual(20);
    expect(worst(costal), JSON.stringify(costal)).toBeLessThan(7.5);
  });
