import type { SourceVolume } from './sourceVolume';
export interface PersonField extends SourceVolume {
  readonly name: string;
  readonly asset: 'abdominal' | 'thoracic';
}
export interface PersonDescriptors {
  readonly fields: readonly PersonField[];
  readonly depth: SourceVolume;
}
export interface AnatomyIdentity {
  readonly person: string;
  readonly frameId: string;
  readonly revision: string;
}
