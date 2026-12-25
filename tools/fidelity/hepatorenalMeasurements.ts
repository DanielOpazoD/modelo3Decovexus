/** Métricas de imagen para QA, no índice diagnóstico: hígado y corteza a profundidad emparejada. */
export interface MatchedSample {
  tissue: 'liver' | 'cortex';
  depthMm: number;
  gray: number;
}
export function matchedBands(samples: readonly MatchedSample[], minimum = 30) {
  const bins = new Map<number, { liver: number[]; cortex: number[] }>();
  for (const s of samples) {
    if (!Number.isFinite(s.gray) || s.gray < 0 || s.gray > 255 || !Number.isFinite(s.depthMm) || s.depthMm < 0) continue;
    const key = Math.floor(s.depthMm / 5);
    let bin = bins.get(key);
    if (!bin) {
      bin = { liver: [], cortex: [] };
      bins.set(key, bin);
    }
    bin[s.tissue].push(s.gray);
  }
  const stats = (a: number[]) => {
    const n = a.length,
      mean = a.reduce((s, x) => s + x, 0) / n;
    return { n, mean, sd: Math.sqrt(a.reduce((s, x) => s + (x - mean) ** 2, 0) / n), saturated: a.filter((x) => x >= 250).length / n };
  };
  const bands = [...bins]
    .sort(([a], [b]) => a - b)
    .filter(([, b]) => b.liver.length >= minimum && b.cortex.length >= minimum)
    .map(([i, b]) => {
      const liver = stats(b.liver),
        cortex = stats(b.cortex);
      return { fromMm: i * 5, toMm: (i + 1) * 5, liver, cortex, ratio: cortex.mean > 0 ? liver.mean / cortex.mean : null };
    });
  const valid = bands.filter((b) => b.ratio !== null),
    weight = valid.reduce((s, b) => s + Math.min(b.liver.n, b.cortex.n), 0);
  return {
    bands,
    matchedPixels: weight,
    ratio: weight ? valid.reduce((s, b) => s + b.ratio! * Math.min(b.liver.n, b.cortex.n), 0) / weight : null,
  };
}
