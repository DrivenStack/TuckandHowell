"use client";

import { useRef } from "react";
import { useServerInsertedHTML } from "next/navigation";
import { THEME_STORAGE_KEY } from "@/store/app";

/** Applies the saved theme before first paint, so there is no flash. */
const script = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

/**
 * Puts the theme script into the server HTML outside React's tree, so React never compares it
 * during hydration. Browser extensions that add their own <script> tags to <head> then cannot
 * cause a hydration error. Inserted once, on the first page load; the class it sets on <html>
 * is kept up to date by ThemeSync in providers.tsx.
 */
export function ThemeScript() {
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return <script dangerouslySetInnerHTML={{ __html: script }} />;
  });
  return null;
}
