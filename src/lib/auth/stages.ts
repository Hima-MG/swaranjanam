// Browser sign-in stages: safe diagnostics and time limits. Only stage names,
// outcomes, HTTP statuses and Firebase error codes are logged: never tokens,
// emails or other credentials.

export type AuthStage = "init" | "popup" | "id-token" | "session";

/** A sign-in failure tied to the stage it happened in. */
export type AuthStageReason = "timeout" | "network" | "redirect-incomplete";

export class AuthStageError extends Error {
  readonly stage: AuthStage;
  readonly reason: AuthStageReason;

  constructor(stage: AuthStage, reason: AuthStageReason) {
    super(`auth/${stage}-${reason}`);
    this.name = "AuthStageError";
    this.stage = stage;
    this.reason = reason;
  }
}

export function authStage(stage: AuthStage, outcome: string, details: Record<string, string | number> = {}) {
  console.info("[auth]", JSON.stringify({ stage, outcome, ...details }));
}

/** Rejects with a stage timeout if `promise` has not settled in `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, stage: AuthStage): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AuthStageError(stage, "timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
