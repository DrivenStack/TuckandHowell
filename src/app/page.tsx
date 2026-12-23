import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StatsView } from "@/components/views/stats";
import { SHOW_STATS } from "@/components/layout/nav";

export const metadata: Metadata = { title: "Callcenter Stats" };

export default function Page() {
  // While the Stats tab is hidden, the home page is Callbacks
  if (!SHOW_STATS) redirect("/callbacks");
  return <StatsView />;
}
