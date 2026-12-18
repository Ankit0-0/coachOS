/** Runs `task` with `setPending(true)` around it, and always clears it. */
export async function withPending<T>(setPending: (pending: boolean) => void, task: () => Promise<T>): Promise<T> {
  setPending(true);
  try {
    return await task();
  } finally {
    setPending(false);
  }
}
