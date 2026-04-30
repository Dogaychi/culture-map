function mergeAbortSignals(
  timeoutSignal: AbortSignal,
  callerSignal?: AbortSignal | null
): AbortSignal {
  if (!callerSignal) return timeoutSignal;

  const any = AbortSignal.any as
    | ((signals: AbortSignal[]) => AbortSignal)
    | undefined;

  if (typeof any === "function") {
    return any([callerSignal, timeoutSignal]);
  }

  const combined = new AbortController();
  const abortCombined = () => combined.abort();

  if (callerSignal.aborted) {
    abortCombined();
    return combined.signal;
  }

  callerSignal.addEventListener("abort", abortCombined, { once: true });
  timeoutSignal.addEventListener("abort", abortCombined, { once: true });

  return combined.signal;
}

export async function fetchJson<T>(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 8000, signal: callerSignal, ...rest } = init;
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => timeoutController.abort(), timeoutMs);

  const signal = mergeAbortSignals(timeoutController.signal, callerSignal);

  try {
    const response = await fetch(input, {
      ...rest,
      signal,
    });

    if (!response.ok) {
      throw new Error(`Request failed: ${response.status}`);
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}
