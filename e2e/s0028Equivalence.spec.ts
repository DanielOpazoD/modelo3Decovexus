import { expect, test } from '@playwright/test';
import { Tissue } from '../src/anatomy/tissues';
import { BOOT_MS, budget } from './support';

/**
 * Gate de equivalencia TS ↔ GLSL: la prueba que sostiene el invariante 1 en su conjunto. En cada caso, las trece ventanas (tejido
 * lejos de bordes, vaso y velocidad), el volumen del tronco (exacto lejos de las caras, ≥ 1 mm) y la cáscara de las caras. La
 * proyección de pared parte de los mismos nodos de profundidad en ambos backends. Se exige lo mismo en Metal y en SwiftShader.
 *
 * El volumen no compara el tubo digestivo ni la grasa mesentérica y perirrenal, cuya distancia a la cara no llega a 1 mm: su
 * paridad la sostienen las ventanas y `s0028SolidsGpu.spec.ts`.
 */
const CASES = ['normal-adult', 'severe-congestion', 'af-moderate-congestion'] as const;

// Un caso por prueba, cada uno con su plazo: en SwiftShader local tardan 8–10 min por caso, casi todo en compilar los programas
// en su primer uso; en la CI, 46–59 s por caso (15-11-2026).
for (const id of CASES)
  test(`s0028 (${id}): la anatomía GLSL coincide con la TypeScript en tejido, vaso, velocidad y caras`, async ({ page }) => {
    budget(420_000);
    await page.goto('/?e2e=1');
    await expect(page.locator('#status')).toContainText(/\d+ fps/, { timeout: BOOT_MS });
    await page.selectOption('#case-select', id);
    await expect.poll(() => page.evaluate(() => typeof window.__vexusTest?.equivalenceSweep), { timeout: 30_000 }).toBe('function');
    // El caso pedido es el vivo: si no carga, bootstrap conserva el anterior y el gate mediría otro paciente.
    await expect.poll(() => page.evaluate(() => window.__vexusTest!.sim().patient.id), { message: 'caso cargado' }).toBe(id);
    const report = await page.evaluate(() => window.__vexusTest!.equivalenceSweep());
    expect(report.map((r) => r.id)).toEqual([
      'subxiphoid',
      'epigastric',
      'intercostal',
      'subcostal',
      'flank',
      'portal',
      'portalTrunk',
      'renal',
      'hepatorenal',
      'portalSubcostal',
      'splenorenal',
      'aortaSagittal',
      'heart4c',
    ]);
    for (const r of report) {
      const tag = `${id}/${r.id}: ${JSON.stringify(r)}`;
      expect(r.interiorAgreement, tag).toBeGreaterThanOrEqual(0.99);
      expect(r.vesselAgreement, tag).toBeGreaterThanOrEqual(0.98);
      expect(r.velocityP95RelErr, tag).toBeLessThanOrEqual(0.02);
    }
    // el gate tiene dientes: las ventanas vasculares contienen sangre que comparar (medido en el sano: 57–875 celdas)
    for (const w of ['subxiphoid', 'epigastric', 'intercostal', 'subcostal', 'portal', 'portalSubcostal', 'renal'])
      expect(report.find((r) => r.id === w)!.bloodCells, `${id}/${w}`).toBeGreaterThan(40);
    // Volumen: con 120 000 puntos pasan de 40 000 los interiores, y de 300 los de miocardio, cuya pared es fina (decisión 545).
    // Cada tejido lleva su mínimo: un acuerdo exacto no dice nada de un tejido sin puntos.
    const vol = await page.evaluate(() => window.__vexusTest!.volumeEquivalence(120_000));
    const vtag = `${id}/volumen: ${JSON.stringify(vol)}`;
    expect(vol.interiorPoints, vtag).toBeGreaterThan(40_000);
    expect(vol.tissueAgreement, vtag).toBe(1);
    for (const [tissue, min] of [
      ['Liver', 3000],
      ['Muscle', 2000],
      ['Fat', 2000],
      ['Myocardium', 300],
      ['Vertebra', 500],
      ['RenalCortex', 300],
      ['Spleen', 100],
      ['Pancreas', 50],
      ['Cartilage', 100],
      ['Psoas', 50],
      // medido: 3461, 249 (828 con las costillas del TAC, más gruesas), 273, 175 y 156
      ['QuadratusLumborum', 1700],
      ['Bone', 120],
      ['RenalMedulla', 130],
      ['Diaphragm', 100],
      ['Fluid', 75],
    ] as const)
      expect(vol.byTissue[tissue] ?? 0, `${vtag} ${tissue}`).toBeGreaterThan(min);
    expect(vol.bloodPoints, vtag).toBeGreaterThan(300);
    expect(vol.vesselAgreement, vtag).toBe(1);
    expect(vol.velocityP95RelErr, vtag).toBeLessThan(1e-3);
    expect(vol.interfacePoints, vtag).toBeGreaterThan(300);
    expect(vol.interfaceAgreement, vtag).toBe(1);
    expect(vol.interfaceDistanceMaxErr, vtag).toBeLessThan(0.02);
    const shell = await page.evaluate(() => window.__vexusTest!.interfaceShell());
    const stag = `${id}/cáscara: ${JSON.stringify(shell)}`;
    expect(shell.points, stag).toBeGreaterThan(5000);
    // las caras de s0028: su pared (piel, Scarpa, fascia profunda, peritoneo), sus vísceras y vasos, costillas y cartílago
    for (const face of [
      'SkinFat',
      'Scarpa',
      'DeepFascia',
      'Peritoneum',
      'IvcLumen',
      'VeinLumen',
      'PortalLumen',
      'ArteryLumen',
      'LiverCapsule',
      'DiaphragmLiver',
      'RenalCapsule',
      'PancreasCapsule',
      'BowelLumen',
      'RibCortex',
      'Perichondrium',
    ])
      expect(shell.byInterface[face] ?? 0, stag).toBeGreaterThan(50);
    expect(shell.agreement, stag).toBeGreaterThanOrEqual(0.999);
    expect(shell.distanceMaxErr, stag).toBeLessThan(0.02);
    // Saltos del propio campo decididos por el redondeo (529): 1 de 143 000 el 22-12-2026.
    expect(shell.jumps, stag).toBeLessThanOrEqual(5);
    if (id === 'severe-congestion') {
      const points = await page.evaluate(() => {
        const sim = window.__vexusTest!.sim();
        const { anatomy, sample, scene } = sim;
        const mouth = scene.vesselById.get('ivcSupra')!.tube.nodes.at(-1)!.p;
        // El centro del tabique interauricular en este instante (se mueve con el latido, decisión 545): sobre su eje, lo más lejos
        // de la sangre. Después, la luz izquierda y la boca de la cava.
        const { heartField } = scene.person.cpu.regional!;
        const across = Array.from({ length: 17 }, (_, i): [number, number, number] => {
          const t = (i - 8) / 2;
          return [-7.5 + 0.6234 * t, 9.5 - 0.7596 * t, 32.5 + 0.1855 * t];
        });
        const depth = across.map((p) => heartField(p, sample.ventricles!).blood);
        const septum = across[depth.indexOf(Math.max(...depth))];
        const material: [number, number, number][] = [septum, [-10.5, -1.28, 34.48], mouth];
        const world = material.map((p) => anatomy.deformation.toWorld(p, sample.resp));
        const gpu = sim.gpuQuery(new Float32Array(world.flat()), sim.frame, true);
        return world.map((p, i) => {
          const cpu = anatomy.classifyWorld(p, sample);
          return {
            cpu: [cpu.tissue, cpu.vessel, cpu.interface],
            gpu: [gpu.tissue[i], scene.vessels[gpu.vessel[i]]?.id ?? null, gpu.iface[i]],
          };
        });
      });
      for (const point of points) expect(point.gpu).toEqual(point.cpu);
      expect(points.map(({ cpu }) => cpu.slice(0, 2))).toEqual([
        [Tissue.Myocardium, null],
        [Tissue.Blood, null],
        [Tissue.Blood, 'ivcSupra'],
      ]);
    }
    // Ningún catch ha informado a errorLog (invariante 6): un caso que falla en silencio no es un acuerdo.
    expect(await page.evaluate(() => window.__vexusTest!.loggedErrors()), id).toEqual([]);
  });
