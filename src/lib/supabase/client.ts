import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

export function getSupabaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
}

export function getSupabasePublishableKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ""
  ).trim();
}

export function isSupabaseConfigured(): boolean {
  const url = getSupabaseUrl();
  const key = getSupabasePublishableKey();
  if (!url || !key) return false;
  if (url.includes("your-supabase") || key.includes("your-supabase")) return false;
  return url.startsWith("http://") || url.startsWith("https://");
}

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (typeof window === "undefined") return null;

  if (!browserClient) {
    browserClient = createBrowserClient(getSupabaseUrl(), getSupabasePublishableKey(), {
      global: {
        fetch: async (input, init) => {
          const controller = new AbortController();
          const inherited = init?.signal || (input instanceof Request ? input.signal : undefined);
          const abort = () => controller.abort();
          if (inherited?.aborted) abort();
          else inherited?.addEventListener("abort", abort, { once: true });
          const timer = setTimeout(abort, 20000);
          try { return await fetch(input, { ...init, signal: controller.signal }); }
          finally { clearTimeout(timer); inherited?.removeEventListener("abort", abort); }
        },
      },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return browserClient;
}
