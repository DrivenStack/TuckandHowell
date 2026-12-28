import type { Metadata } from "next";
import { ReviewViewPage } from "@/components/views/review";

export const metadata: Metadata = { title: "Review" };

/** DrivenStack team only: the proxy sends everyone else away */
export default function Page() {
  return <ReviewViewPage />;
}
