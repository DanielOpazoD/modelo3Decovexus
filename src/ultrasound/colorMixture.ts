import { COLOR_WALL_FILTER_GLSL } from './colorWallFilter';

/** Expected lag-one correlations of the spatial samples, not acquired IQ ensembles.
 * Each component retains its own sampled phase, diffuse echo and wall-filter response before mixing.
 * The estimated width and stationary filter model are unchanged.
 * @twin mezcla-color
 */
export const COLOR_MIXTURE_GLSL = /* glsl */ `
${COLOR_WALL_FILTER_GLSL}
vec4 colorMixture(float frequency[COLOR_SAMPLES], bool blood[COLOR_SAMPLES], float backscatter[COLOR_SAMPLES], float bloodPower, float tissuePower,
                  float width, float cutoff, float prf, out vec2 tissueR1) {
  vec4 result = vec4(0.0);
  tissueR1 = vec2(0.0);
  for (int i = 0; i < COLOR_SAMPLES; i++) {
    float f = frequency[i];
    float a = backscatter[i];
    float power = colorWallResponseHz(f, cutoff, prf) * (blood[i] ? bloodPower : tissuePower * a * a) / float(COLOR_SAMPLES);
    float folded = f - prf * floor(f / prf + 0.5);
    vec2 r1 = power * colorPhase(folded / prf);
    if (blood[i]) {
      float rho = exp(-2.0 * pow(3.14159265 * abs(f) * width / prf, 2.0));
      result.xy += rho * r1;
      result.z += power;
    } else {
      tissueR1 += r1;
      result.w += power;
    }
  }
  return result;
}
`;
