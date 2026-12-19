import { HelpAssistant } from "@/components/lms/student/help-assistant";
import { siteConfig } from "@/config/site";

/** Student area: every page gets the floating help / WhatsApp button. */
export default function StudentLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <>
      {children}
      <HelpAssistant whatsappUrl={siteConfig.contact.whatsappUrl} />
    </>
  );
}
