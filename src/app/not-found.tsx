import { SiteShell } from "@/components/layout/site-shell";
import { NotFoundMessage } from "@/components/shared/not-found-message";

/** Addresses that match no page: rendered outside every layout, so it brings its own header and footer. */
export default function NotFound() {
  return (
    <SiteShell>
      <NotFoundMessage />
    </SiteShell>
  );
}
