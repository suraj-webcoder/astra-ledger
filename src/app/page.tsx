import { DashboardShell } from "@/components/dashboard-shell";
import { WorkspaceProvider } from "@/components/workspace-provider";
import { isPlaidConfigured } from "@/lib/env";

export default async function Home({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const params = searchParams ? await searchParams : { tab: undefined };

  const validTabs = [
    "overview",
    "analytics",
    "budgets",
    "goals",
    "recurring",
    "ledger",
    "people",
    "simulator",
    "audit",
    "quarantine",
    "emi",
    "reminders",
    "search",
    "reports",
    "activity",
    "recycle",
    "settings",
  ] as const;

  const tab = params?.tab;
  const initialTab =
    tab && (validTabs as readonly string[]).includes(tab)
      ? (tab as (typeof validTabs)[number])
      : "overview";

  return (
    <WorkspaceProvider>
      <DashboardShell
        initialTab={initialTab}
        canConnectPlaid={isPlaidConfigured}
        allowDemoToggle
      />
    </WorkspaceProvider>
  );
}
