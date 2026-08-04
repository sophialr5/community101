// Generic backoff helper — not Google-specific, so it's testable with a controllable
// stub function instead of real network calls.
const DEFAULT_DELAYS_MS = [500, 1000, 2000];

export async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  {
    delaysMs = DEFAULT_DELAYS_MS,
    shouldRetry = () => true,
  }: { delaysMs?: number[]; shouldRetry?: (error: unknown) => boolean } = {}
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= delaysMs.length || !shouldRetry(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt]));
    }
  }
}
