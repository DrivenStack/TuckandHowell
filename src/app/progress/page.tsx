import type { Metadata } from "next";
import { ProgressViewPage } from "@/components/views/progress";

export const metadata: Metadata = { title: "Progress" };

/** Super Admin only (and the DrivenStack team as a preview): the proxy sends everyone else away */
export default function Page() {
  return <ProgressViewPage />;
}
