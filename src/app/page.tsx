import { DashboardShell } from "@/components/dashboard-shell";
import { WorkspaceProvider } from "@/components/workspace-provider";
import { isPlaidConfigured } from "@/lib/env";

// Financial records are browser-local. The public shell can be built statically.
export const dynamic = "force-static";

export default function Home() {
  return (
    <WorkspaceProvider>
      <DashboardShell initialTab="overview" canConnectPlaid={isPlaidConfigured} allowDemoToggle />
    </WorkspaceProvider>
  );
}
