import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from "firebase/auth";

import { sanitizeNextPath } from "@/lib/auth/constants";
import { AuthStageError, authStage, withTimeout } from "@/lib/auth/stages";
import { getClientAuth, isIOSInstalledApp } from "@/lib/firebase/client";

// Browser-side auth flows. Each sign-in exchanges the Firebase ID token for a
// server session cookie, then signs the client SDK out again.

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  phone?: string;
}

function nextFromUrl(): string | null {
  return sanitizeNextPath(new URLSearchParams(window.location.search).get("next"));
}

/**
 * Turns a failed session request into a message for the login form. Only
 * fixed, user-facing text is shown — never raw server output.
 */
async function readError(response: Response): Promise<string> {
  switch (response.status) {
    case 401: {
      // The server sends a short, safe explanation (expired or stale sign-in).
      const fallback = "Your sign-in could not be verified. Please try again.";
      try {
        const data = (await response.json()) as { error?: unknown };
        return typeof data.error === "string" && data.error.length < 120 ? data.error : fallback;
      } catch {
        return fallback;
      }
    }
    case 403:
      return "Your browser blocked the sign-in request. Open the site from its usual address, reload the page and try again.";
    case 503:
      return "Sign-in is temporarily unavailable. Please try again later or contact the academy.";
    default:
      return "Could not sign you in. Please try again.";
  }
}

/** Creates the server session and returns the URL to navigate to. */
async function establishSession(user: User, profile?: { displayName?: string; phone?: string }) {
  const auth = await getClientAuth();
  try {
    const idToken = await withTimeout(user.getIdToken(), 15_000, "id-token");
    authStage("id-token", "ok");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    let response: Response;
    try {
      response = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ idToken, profile, next: nextFromUrl() }),
        signal: controller.signal,
      });
    } catch {
      throw new AuthStageError("session", controller.signal.aborted ? "timeout" : "network");
    } finally {
      clearTimeout(timer);
    }
    authStage("session", response.ok ? "ok" : "refused", { status: response.status });
    if (!response.ok) throw new Error(await readError(response));
    const { redirectTo } = (await response.json()) as { redirectTo: string };
    return redirectTo;
  } finally {
    // The HttpOnly cookie is now the only credential; drop the client copy.
    // Not awaited: an in-memory sign-out must never hold up the redirect.
    void signOut(auth).catch(() => undefined);
  }
}

export async function loginWithEmail(email: string, password: string) {
  const auth = await getClientAuth();
  const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
  return establishSession(user);
}

export async function registerWithEmail(input: RegisterInput) {
  const auth = await getClientAuth();
  const { user } = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
  const displayName = input.name.trim();
  if (displayName) await updateProfile(user, { displayName });
  return establishSession(user, { displayName, phone: input.phone?.trim() });
}

/** Starts Firebase Auth early so Google's popup can open straight from the tap. */
export function prepareGoogleSignIn() {
  void getClientAuth().catch(() => undefined);
}

const REDIRECT_FLAG = "swaraanjanam:google-redirect";

/** True when the page has just come back from a Google redirect sign-in. */
export function hasPendingGoogleRedirect(): boolean {
  try {
    return sessionStorage.getItem(REDIRECT_FLAG) === "1";
  } catch {
    return false;
  }
}

/** Starts the Google redirect (installed iPhone app). Resolves only if the page fails to leave. */
async function startGoogleRedirect(auth: Auth, provider: GoogleAuthProvider): Promise<never> {
  sessionStorage.setItem(REDIRECT_FLAG, "1");
  authStage("popup", "redirecting");
  try {
    await withTimeout(signInWithRedirect(auth, provider), 20_000, "popup");
  } finally {
    sessionStorage.removeItem(REDIRECT_FLAG);
  }
  throw new AuthStageError("popup", "timeout");
}

/** Finishes a Google redirect sign-in after the page comes back. */
async function finishGoogleRedirect() {
  const auth = await withTimeout(getClientAuth(), 20_000, "init");
  const result = await withTimeout(getRedirectResult(auth), 30_000, "popup");
  authStage("popup", result ? "ok" : "no-result", { via: "redirect" });
  if (!result) throw new AuthStageError("popup", "redirect-incomplete");
  return establishSession(result.user);
}

let redirectCompletion: Promise<string> | null = null;

/**
 * Google sign-in. A popup everywhere except the installed iPhone app, where a
 * popup opens in a Safari view Firebase cannot track: there the page goes to
 * Google and comes back, and the call made on return finishes the sign-in
 * (once, however many times it is called).
 */
export function loginWithGoogle(): Promise<string> {
  if (redirectCompletion) return redirectCompletion;
  if (hasPendingGoogleRedirect()) {
    sessionStorage.removeItem(REDIRECT_FLAG);
    redirectCompletion = finishGoogleRedirect().finally(() => {
      redirectCompletion = null;
    });
    return redirectCompletion;
  }
  return startGoogleSignIn();
}

async function startGoogleSignIn() {
  const auth = await withTimeout(getClientAuth(), 20_000, "init");
  authStage("init", "ok");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  if (isIOSInstalledApp()) return startGoogleRedirect(auth, provider);
  authStage("popup", "opening");
  // Generous: the student may be typing a password or approving 2-step verification.
  const { user } = await withTimeout(signInWithPopup(auth, provider), 180_000, "popup");
  authStage("popup", "ok");
  return establishSession(user);
}

const CONTINUE_URL_ERRORS = new Set([
  "auth/unauthorized-continue-uri",
  "auth/invalid-continue-uri",
  "auth/missing-continue-uri",
]);

/**
 * Sends Firebase's password-reset email. The link returns the user to /login
 * when this site's domain is an authorised domain in Firebase; otherwise the
 * request is retried without a return link (Firebase's own page still lets
 * the user set a new password). Nothing is logged.
 */
export async function requestPasswordReset(email: string) {
  const auth = await getClientAuth();
  try {
    await sendPasswordResetEmail(auth, email.trim(), { url: `${window.location.origin}/login` });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (!CONTINUE_URL_ERRORS.has(code)) throw error;
    await sendPasswordResetEmail(auth, email.trim());
  }
}

export async function logout() {
  await fetch("/api/auth/session", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: "{}",
  });
}
