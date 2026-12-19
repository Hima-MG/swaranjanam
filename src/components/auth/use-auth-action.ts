"use client";

import { useState } from "react";

import { authErrorMessage, isSupersededRequest } from "@/lib/auth/errors";
import { AuthStageError } from "@/lib/auth/stages";

/**
 * Runs a sign-in flow that resolves to a redirect URL, tracking pending and
 * error state. On success it does a full page navigation so every server
 * component (navbar included) re-renders with the new session cookie.
 * Every failure, including a stage timeout, resets the loading state.
 */
export function useAuthAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<string>) {
    setPending(true);
    setError(null);
    try {
      const redirectTo = await action();
      window.location.assign(redirectTo);
      // Stay pending while the browser navigates away, but never forever.
      setTimeout(() => setPending(false), 15_000);
    } catch (err) {
      // Safe diagnostics: the stage and Firebase error code only (never tokens or input).
      const code =
        err instanceof AuthStageError
          ? err.message
          : err && typeof err === "object" && "code" in err
            ? String(err.code)
            : (err as Error)?.name;
      console.warn("[auth] sign-in failed:", code ?? "unknown");
      if (!isSupersededRequest(err)) setError(authErrorMessage(err));
      setPending(false);
    }
  }

  return { pending, error, setError, run };
}
