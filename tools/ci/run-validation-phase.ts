/** Mismo ejecutor por fase en CI y en el lote local; el veredicto conserva la reconciliación original. */
import { assertValidationPhase } from './validationEvidence';
import { executeCoreShard, executeValidationPhase, mergeCoreShards } from './validationPhase';
import { runLocalValidation } from './localValidation';
const [phase, part] = process.argv.slice(2);
if (phase === 'all') await runLocalValidation();
else if (phase === 'core' && part === 'merge') await mergeCoreShards();
else if (phase === 'core' && part) await executeCoreShard(part);
else {
  assertValidationPhase(phase);
  await executeValidationPhase(phase);
}
