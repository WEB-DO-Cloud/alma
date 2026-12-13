class StartupTimeoutError extends Error {
  constructor() {
    super("startup step timed out");
    this.name = "StartupTimeoutError";
  }
}

export function isStartupTimeout(error: unknown): boolean {
  return error instanceof StartupTimeoutError;
}

/** Reject a startup read that would otherwise keep the native splash up forever. */
export function withStartupTimeout<T>(promise: Promise<T>, ms = 6_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new StartupTimeoutError()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
