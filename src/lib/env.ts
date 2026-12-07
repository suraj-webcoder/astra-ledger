const parseBoolean = (value: string | undefined, fallback: boolean) => {
  if (value === undefined) {
    return fallback;
  }

  return value.toLowerCase() === "true";
};

export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  plaidClientId: process.env.PLAID_CLIENT_ID ?? "",
  plaidSecret: process.env.PLAID_SECRET ?? "",
  plaidEnv: process.env.PLAID_ENV ?? "sandbox",
  plaidWebhookUrl: process.env.PLAID_WEBHOOK_URL ?? "",
  useSampleData: parseBoolean(process.env.USE_SAMPLE_DATA, false),
  seedDemoWorkspace: parseBoolean(process.env.SEED_DEMO_WORKSPACE, false),
};

export const isDatabaseConfigured = Boolean(
  env.supabaseUrl &&
    env.supabaseAnonKey &&
    (env.supabaseUrl.startsWith("http://") || env.supabaseUrl.startsWith("https://"))
);
export const isSupabaseConfigured = isDatabaseConfigured;
export const isPlaidConfigured = Boolean(env.plaidClientId && env.plaidSecret);
