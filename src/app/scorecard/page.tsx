import type { Metadata } from "next";
import { Suspense } from "react";
import { ScorecardView } from "@/components/views/scorecard";

export const metadata: Metadata = { title: "Weekly scorecard" };

export default function Page() {
  // The chosen week is read from the address, so it renders in the browser
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-[var(--radius-hero)] bg-subtle" aria-hidden />}>
      <ScorecardView />
    </Suspense>
  );
}
