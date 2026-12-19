import { Suspense } from "react";

import { HelpAssistant } from "@/components/lms/student/help-assistant";
import { siteConfig } from "@/config/site";

/** Student area: every page gets the floating help / WhatsApp button. */
export default function StudentLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <>
      {children}
      {/* Room at the end of each page so the floating support button never covers the last controls. */}
      <div aria-hidden="true" className="h-20" />
      {/* Reads the current path (for a page-specific message), so it renders inside Suspense. */}
      <Suspense fallback={null}>
        <HelpAssistant whatsappUrl={siteConfig.contact.whatsappUrl} />
      </Suspense>
    </>
  );
}
