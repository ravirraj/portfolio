export function assertValidVector(
  vec: Float32Array | number[],
  expectedDimensions?: number,
  label = "vector",
): void {
  if (!vec || typeof vec.length !== "number" || vec.length === 0) {
    throw new Error(`Invalid ${label}: empty vector`);
  }
  if (
    expectedDimensions !== undefined &&
    vec.length !== expectedDimensions
  ) {
    throw new Error(
      `Dimension mismatch for ${label}: expected ${expectedDimensions}, got ${vec.length}`,
    );
  }
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    if (!Number.isFinite(v)) {
      throw new Error(`Invalid ${label}: non-finite value at index ${i}`);
    }
    normSq += v * v;
  }
  if (normSq === 0) {
    throw new Error(`Invalid ${label}: zero-magnitude vector`);
  }
}

export function l2Normalize(vec: Float32Array | number[]): Float32Array {
  assertValidVector(vec);
  const out = new Float32Array(vec.length);
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const invNorm = 1 / Math.sqrt(normSq);
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] * invNorm;
  }
  return out;
}

export function cosineSimilarity(
  a: Float32Array | number[],
  b: Float32Array | number[],
): number {
  assertValidVector(a, undefined, "vector A");
  assertValidVector(b, a.length, "vector B");

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
