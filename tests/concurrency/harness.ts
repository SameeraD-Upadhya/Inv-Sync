export interface HarnessResult<T> {
  total: number;
  succeeded: number;
  failed: number;
  peakInFlight: number;
  durationMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  results: { ok: boolean; value?: T; error?: unknown }[];
}

export async function runConcurrent<T>(
  total: number,
  concurrency: number,
  taskFn: (index: number) => Promise<T>
): Promise<HarnessResult<T>> {
  const results: { ok: boolean; value?: T; error?: unknown }[] = new Array(total);
  const latencies: number[] = new Array(total);
  let nextIndex = 0;
  let inFlight = 0;
  let peakInFlight = 0;
  let succeeded = 0;
  let failed = 0;

  const startAll = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= total) break;

      inFlight += 1;
      if (inFlight > peakInFlight) peakInFlight = inFlight;
      const t0 = performance.now();
      try {
        const value = await taskFn(idx);
        results[idx] = { ok: true, value };
        succeeded += 1;
      } catch (error) {
        results[idx] = { ok: false, error };
        failed += 1;
      } finally {
        latencies[idx] = performance.now() - t0;
        inFlight -= 1;
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, total) }, () => worker());
  await Promise.all(workers);

  const durationMs = performance.now() - startAll;
  const sorted = [...latencies].sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

  return {
    total,
    succeeded,
    failed,
    peakInFlight,
    durationMs,
    p50Ms: pct(0.5),
    p95Ms: pct(0.95),
    p99Ms: pct(0.99),
    results,
  };
}
