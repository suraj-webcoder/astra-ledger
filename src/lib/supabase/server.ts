import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export function getServerSupabaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
}

export function getServerSupabasePublishableKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ""
  ).trim();
}

export function isServerSupabaseConfigured(): boolean {
  const url = getServerSupabaseUrl();
  const key = getServerSupabasePublishableKey();
  if (!url || !key) return false;
  return url.startsWith("http://") || url.startsWith("https://");
}

export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  if (!isServerSupabaseConfigured()) return null;
  const cookieStore = await cookies();

  return createServerClient(getServerSupabaseUrl(), getServerSupabasePublishableKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component where setting cookies is a no-op.
        }
      },
    },
  });
}

/**
 * Server-only privileged client for operations such as Plaid access_token persistence.
 * NEVER import this in client components.
 */
export function createSupabaseServiceClient(): SupabaseClient | null {
  const url = getServerSupabaseUrl();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
