import { NextResponse } from "next/server";

import { env, isPlaidConfigured, isSupabaseConfigured } from "@/lib/env";
import { isServerSupabaseConfigured } from "@/lib/supabase/server";

export async function GET() {
  const supabaseConfigured = isSupabaseConfigured && isServerSupabaseConfigured();

  return NextResponse.json(
    {
      ok: true,
      timestamp: new Date().toISOString(),
      mode: env.useSampleData ? "sample" : "offline-first",
      services: {
        supabase: supabaseConfigured ? "configured" : "not_configured",
        localStorage: "indexeddb_active",
        plaid: isPlaidConfigured ? "configured" : "not_configured",
      },
    },
    { status: 200 },
  );
}
