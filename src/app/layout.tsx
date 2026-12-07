import type { Metadata } from "next";

import "./globals.css";

import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/doodle-toast";
import { PwaRegister } from "@/components/pwa-register";

export const metadata: Metadata = {
  title: "Astra Ledger",
  description:
    "A hand-drawn, sketch-inspired personal finance and lending notebook powered by TypeUI Doodle design system.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [
      { url: "/icon.png", sizes: "192x192", type: "image/png" },
    ],
  },
};

const themeInitScript = `
(function(){
  try {
    var p = new URLSearchParams(window.location.search);
    var t = p.get('theme');
    var k = 'astra-theme';
    var s = (t === 'light' || t === 'dark') ? t : localStorage.getItem(k);
    var d = document.documentElement;
    d.classList.remove('light','dark');
    if (s === 'light' || s === 'dark') { d.classList.add(s); }
    else { d.classList.add(window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'); }
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased dark" suppressHydrationWarning>
      <head>
        <script
          id="astra-theme-init"
          // Server-rendered script: sets `html.light`/`html.dark` before React hydrates.
          dangerouslySetInnerHTML={{ __html: themeInitScript }}
        />
      </head>
      <body className="min-h-full flex flex-col font-sans bg-[var(--background)] text-[var(--foreground)]">
        <ThemeProvider>
          <ToastProvider>
            <PwaRegister />
            {children}
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
