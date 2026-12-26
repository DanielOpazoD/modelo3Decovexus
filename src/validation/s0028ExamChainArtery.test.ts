// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { NORMAL_ADULT } from '../cases';
import { visibleCentre } from './support/s0028ExamChain';
import { acquire, openSession, probeAt } from './support/studentChain';
beforeAll(() => {
  loadS0028();
}, 60_000);

describe('s0028: cadena del alumno, la arteria que comparte la puerta renal en el sano (decisión 566)', () => {
  // El azar del moteado deja alguna toma suelta con un hueco más largo que el recuperable. En la fibrilación, además, el valle de algún
  // latido (2,4 cm/s) queda bajo el suelo de la banda a 6 kHz; a la escala de la aplicación todas salen continuas.
  describe.each([
    { base: NORMAL_ADULT, window: 'renal', takes: 10, least: 9 },
    { base: NORMAL_ADULT, window: 'hepatorenal', takes: 5, least: 4 },
  ] as const)(
    '$base.label, $window: la arteria que comparte la puerta no hace bifásica la interlobar 1 (decisión 566)',
    ({ base, window, takes, least }) => {
      const read: string[] = [];
      // Cada toma en su caso: con cobertura, en la CI, una sola tarda más de medio minuto.
      it.each(Array.from({ length: takes }, (_, i) => i))('toma %i, en su centro visible', (i) => {
        const session = openSession(base, 'apnea-expiratory', i * 1000),
          contact = probeAt(session, window),
          gate = visibleCentre(session, contact, 'interlobarVein1');
        const m = acquire(session, contact, gate, 'renal', { prfHz: 6000, seconds: 8.5, wallFilterHz: 20 }).captures.at(-1)?.m;
        expect(m).toBeTruthy();
        read[i] = m!.quality.issue ?? m!.pattern;
      });
      it(`continuas, ${least} de ${takes} o más`, () => {
        expect(read, 'las tomas deben correr antes').toHaveLength(takes);
        expect(read.filter((r) => r === 'continuous').length, read.join(', ')).toBeGreaterThanOrEqual(least);
      });
    },
  );
});
