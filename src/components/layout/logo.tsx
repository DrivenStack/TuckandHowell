import Image from "next/image";
import { cn } from "@/lib/utils";

/** The Tuck & Howell logo (public/logo.png, 2100 x 771). Set its width with className, and `sizes` to match it. */
export function Logo({ className, sizes }: { className?: string; sizes: string }) {
  return <Image src="/logo.png" alt="Tuck & Howell Plumbing, Heating & Air" width={2100} height={771} sizes={sizes} loading="eager" className={cn("h-auto", className)} />;
}
