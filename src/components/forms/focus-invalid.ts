const FOCUSABLE = "input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])";

/**
 * Moves focus to the first control marked aria-invalid in the open dialog, or on
 * the page. Focusing also scrolls it into view, so after a refused save the user
 * is taken to the field that needs correcting, however long the form is.
 */
export function focusFirstInvalid(): void {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]');
  const root = dialogs[dialogs.length - 1] ?? document;
  for (const marked of root.querySelectorAll<HTMLElement>('[aria-invalid="true"]')) {
    const control = marked.matches(FOCUSABLE) ? marked : marked.querySelector<HTMLElement>(FOCUSABLE);
    if (!control || control.getClientRects().length === 0) continue;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: "center" });
    return;
  }
}
