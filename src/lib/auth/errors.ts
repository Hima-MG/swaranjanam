// Maps Firebase client error codes to friendly messages. Deliberately vague
// for credential errors so the UI does not reveal whether an account exists.

const messages: Record<string, string> = {
  "auth/invalid-credential": "Incorrect email or password.",
  "auth/wrong-password": "Incorrect email or password.",
  "auth/user-not-found": "Incorrect email or password.",
  "auth/invalid-email": "Please enter a valid email address.",
  "auth/missing-password": "Please enter your password.",
  "auth/weak-password": "Please choose a stronger password (at least 8 characters).",
  "auth/email-already-in-use": "An account with this email already exists. Try signing in instead.",
  "auth/user-disabled": "This account has been disabled. Please contact the academy.",
  "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
  "auth/network-request-failed": "Network error. Check your connection and try again.",
  "auth/popup-blocked": "The sign-in popup was blocked. Please allow popups for this site and try again.",
  "auth/popup-closed-by-user": "The Google sign-in window was closed before finishing. Please try again.",
  "auth/cancelled-popup-request": "The Google sign-in window was closed before finishing. Please try again.",
  "auth/user-cancelled": "Google sign-in was cancelled. Please try again.",
  "auth/web-storage-unsupported": "Your browser is blocking the storage Google sign-in needs. Allow cookies for this site, or sign in with email and password.",
  "auth/init-timeout": "Google sign-in could not start. Check your connection, turn off content blockers for this site and try again.",
  "auth/popup-timeout": "Google sign-in took too long. Close the Google window and try again.",
  "auth/popup-ios-installed-app":
    "Google sign-in isn't available inside the installed iPhone app yet. Sign in with your email and password, or open swaraanjanam.in in Safari to continue with Google.",
  "auth/id-token-timeout": "Google signed you in, but we couldn't confirm it in time. Please try again.",
  "auth/session-timeout": "Our server took too long to respond. Please try again.",
  "auth/session-network": "Network error. Check your connection and try again.",
  "auth/account-exists-with-different-credential":
    "An account already exists with this email. Sign in with your email and password instead.",
  "auth/operation-not-allowed": "This sign-in method is not enabled yet. Please contact the academy.",
  "auth/unauthorized-domain": "Sign-in is not enabled for this website address yet.",
  "auth/missing-email": "Please enter your email address.",
  "auth/unauthorized-continue-uri": "Password reset is not set up for this website address yet. Please contact the academy.",
  "auth/invalid-continue-uri": "Password reset is not set up for this website address yet. Please contact the academy.",
  "auth/missing-continue-uri": "Password reset is not set up for this website address yet. Please contact the academy.",
  "auth/invalid-api-key": "Sign-in is not available right now. Please contact the academy.",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "Sign-in is not available right now. Please contact the academy.",
  "auth/quota-exceeded": "Too many requests right now. Please try again later.",
  "auth/internal-error": "Something went wrong on our side. Please try again in a moment.",
  "firebase/not-configured": "Sign-in is not available yet. Please contact the academy.",
};

export function authErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const code = "code" in error && typeof error.code === "string" ? error.code : null;
    if (code && messages[code]) return messages[code];
    if (error instanceof Error && messages[error.message]) return messages[error.message];
    // Errors raised by our own session endpoint already carry a safe message.
    if (!code && error instanceof Error && error.message) return error.message;
  }
  return "Something went wrong. Please try again.";
}

/**
 * A second click while a Google window is already open cancels the first
 * request; that superseded request is not an error worth showing.
 */
export function isSupersededRequest(error: unknown): boolean {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  return code === "auth/cancelled-popup-request";
}
