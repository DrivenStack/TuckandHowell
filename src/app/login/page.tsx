import type { Metadata } from "next";
import { Suspense } from "react";
import { Logo } from "@/components/layout/logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-ground px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-8 flex flex-col items-center gap-3">
          <Logo className="w-[15rem] sm:w-[17rem]" sizes="(min-width: 640px) 272px, 240px" />
          <p className="text-[0.75rem] font-semibold tracking-[0.18em] text-muted-foreground uppercase">Call Center</p>
        </div>
        <section className="rounded-[var(--radius-panel)] border border-t-[3px] border-line border-t-warm bg-panel p-6 shadow-sm sm:p-8" aria-labelledby="login-title">
          <h1 id="login-title" className="text-section font-semibold">
            Sign in
          </h1>
          <p className="mt-1 text-small text-muted-foreground">Use the username and password you were given.</p>
          {/* The form reads ?next= from the address bar, so it renders in the browser */}
          <Suspense fallback={<div className="mt-6 h-[13.5rem]" aria-hidden />}>
            <LoginForm />
          </Suspense>
        </section>
      </div>
    </main>
  );
}
