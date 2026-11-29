/** Compara las envolventes físicas ya medidas con el perfil nominal del checkout, sin ajustar el haz. */
import { readFile } from 'node:fs/promises';
import { median } from '../../src/core/series';
import { axialSigmaMm, lateralFwhmMm } from '../../src/ultrasound/beamModel';
import { bmodeBeam, CONVEX_C35_PROFILE } from '../../src/ultrasound/transducerProfile';

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Se esperaba un objeto del banco DTU.');
  return value as Record<string, unknown>;
}

function numeric(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Medición DTU inválida.');
  return value;
}

function positive(value: unknown): number {
  const number = numeric(value);
  if (number <= 0) throw new Error('La anchura o distancia DTU debe ser positiva.');
  return number;
}

const input = process.argv[2];
if (!input || process.argv.length !== 3) throw new Error('Uso: node --import tsx tools/fidelity/dtuWireModel.ts informe-DTU.json');
const report = object(JSON.parse(await readFile(input, 'utf8')) as unknown);
if (report.schemaVersion !== 1 || report.sequence !== 'duplex/B_mode/seq_0001' || !Array.isArray(report.wires)) {
  throw new Error('Informe incompatible con el banco DTU.');
}
const mode = bmodeBeam(CONVEX_C35_PROFILE, { harmonic: false });
const focusMm = positive(object(report.acquisition).focusMm);
const measurements = report.wires.flatMap((raw: unknown) => {
  const wire = object(raw);
  const { phantomHann, phantomUniform } = object(wire.measurements);
  const paired = [phantomHann, phantomUniform].map((value) => (value === null ? null : object(value)));
  if (paired.some((sample) => sample === null || sample.axialFwhmMm === null || sample.lateralFwhmMm === null)) return [];
  const [hann, uniform] = paired as [Record<string, unknown>, Record<string, unknown>];
  const depthMm = positive(hann.radiusMm);
  return [
    {
      column: numeric(wire.column),
      row: numeric(wire.row),
      depthMm,
      thetaDeg: numeric(hann.thetaDeg),
      lateralStepMm: positive(hann.lateralStepMm),
      axialMm: {
        hann: positive(hann.axialFwhmMm),
        uniform: positive(uniform.axialFwhmMm),
        model: 2.3548 * axialSigmaMm(depthMm, mode),
      },
      lateralMm: {
        hann: positive(hann.lateralFwhmMm),
        uniform: positive(uniform.lateralFwhmMm),
        model: lateralFwhmMm(depthMm, focusMm, mode),
      },
    },
  ];
});
if (!measurements.length) throw new Error('Sin perfiles físicos completos de recepción para comparar.');
const summary = (rows: typeof measurements, axis: 'axialMm' | 'lateralMm') => ({
  hann: median(rows.map((row) => row[axis].hann)),
  uniform: median(rows.map((row) => row[axis].uniform)),
  model: median(rows.map((row) => row[axis].model)),
});
function bands(edges: readonly number[], coordinate: 'depthMm' | 'thetaDeg') {
  return edges.slice(1).flatMap((end, index) => {
    const start = edges[index];
    const rows = measurements.filter((row) => row[coordinate] >= start && row[coordinate] < end);
    return rows.length
      ? [
          {
            interval: [start, end],
            count: rows.length,
            medianCoordinate: median(rows.map((row) => row[coordinate])),
            axialMedianMm: summary(rows, 'axialMm'),
            lateralMedianMm: summary(rows, 'lateralMm'),
          },
        ]
      : [];
  });
}
console.log(
  JSON.stringify(
    {
      profileId: CONVEX_C35_PROFILE.id,
      modelGeometry: CONVEX_C35_PROFILE.geometry,
      focusMm,
      sameWires: measurements.length,
      axialMedianMm: summary(measurements, 'axialMm'),
      lateralMedianMm: summary(measurements, 'lateralMm'),
      depthBandsMm: bands([0, 20, 40, 60, 80, 100, 120, 140, 160], 'depthMm'),
      angleBandsDeg: bands([-21, -14, -7, 0, 7, 14, 21], 'thetaDeg'),
      measurements,
    },
    null,
    2,
  ),
);
