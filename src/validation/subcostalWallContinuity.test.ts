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

for (const patient of [NORMAL_ADULT, SEVERE_CONGESTION])
  it(`${patient.id}: la fascia no se repliega sobre grasa subcutánea al deslizar y girar en las trece ventanas`, () => {
    const { torso } = new AnatomyScene(patient);
    const { s0028WallAt } = torso.person!.regional!;
    const windows = startPointsFor(torso, { person: 's0028' });
    expect(windows).toHaveLength(13);
    let rays = 0;
    const relief: { ray: string; retreatMm: number }[] = [];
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
            relief.push({ ray: `${sp.id} dz ${dz} giro ${dyaw} ${deg}°`, retreatMm });
          }
        }
    // 9.506 rayos cruzan la fascia y ninguno retrocede; con la pared del TAC lo hacían 16, hasta 6,2 mm (decisión 559)
    expect(rays).toBeGreaterThan(9000);
    expect(relief).toEqual([]);
  });
