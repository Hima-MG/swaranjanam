import { cloneElement, Fragment, isValidElement } from "react";

import { Label } from "@/components/ui/label";

/**
 * Labelled control of the teacher forms, with a hint or the server's error under it.
 * A field with an error is really highlighted: the control itself is marked
 * aria-invalid (red outline) and described by the message for screen readers.
 */
export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  const control =
    error && isValidElement<React.AriaAttributes>(children) && children.type !== Fragment
      ? cloneElement(children, { "aria-invalid": true, "aria-describedby": `${id}-error` })
      : children;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id} className="text-sm font-medium text-brown">
        {label}
      </Label>
      {control}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
