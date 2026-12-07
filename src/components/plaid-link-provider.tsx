"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { usePlaidLink, type PlaidLinkOnSuccessMetadata } from "react-plaid-link";
import { saveTransaction } from "@/database/repository";
import { useWorkspace } from "@/components/workspace-provider";

type PlaidLinkContextValue = {
  open: () => void;
  ready: boolean;
  isPending: boolean;
  status: string;
  canConnect: boolean;
  mode: "sample" | "live";
};

const PlaidLinkContext = createContext<PlaidLinkContextValue | null>(null);

export function usePlaidLinkContext() {
  const ctx = useContext(PlaidLinkContext);
  if (!ctx) {
    throw new Error("usePlaidLinkContext must be used within PlaidLinkProvider");
  }
  return ctx;
}

/**
 * Only mounted when Plaid credentials & linkToken are actually available,
 * preventing external CDN requests in true offline-first mode.
 */
function PlaidSdkBridge({
  linkToken,
  canConnect,
  mode,
  status,
  isPending,
  onSuccess,
  children,
}: {
  linkToken: string;
  canConnect: boolean;
  mode: "sample" | "live";
  status: string;
  isPending: boolean;
  onSuccess: (publicToken: string, metadata: PlaidLinkOnSuccessMetadata) => void;
  children: ReactNode;
}) {
  const { open, ready } = usePlaidLink({
    token: linkToken,
    onSuccess,
  });

  const value = useMemo<PlaidLinkContextValue>(
    () => ({
      open: open as () => void,
      ready,
      isPending,
      status,
      canConnect,
      mode,
    }),
    [open, ready, isPending, status, canConnect, mode],
  );

  return <PlaidLinkContext.Provider value={value}>{children}</PlaidLinkContext.Provider>;
}

export function PlaidLinkProvider({
  children,
  canConnect,
  mode,
}: {
  children: ReactNode;
  canConnect: boolean;
  mode: "sample" | "live";
}) {
  const { refreshWorkspace } = useWorkspace();
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [status, setStatus] = useState<string>(
    canConnect
      ? "Ready to open Plaid sandbox and sync transactions."
      : "Running in offline-first Supabase + IndexedDB notebook mode. Add Plaid credentials to connect external banks.",
  );
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!canConnect) {
      return;
    }

    let cancelled = false;

    fetch("/api/plaid/create-link-token", { method: "POST" })
      .then(async (response) => {
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error ?? "Unable to create Plaid link token.");
        }

        if (!cancelled) {
          setLinkToken(data.linkToken);
        }
      })
      .catch((error: Error) => {
        if (!cancelled) {
          setStatus(error.message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canConnect]);

  const onSuccess = useCallback(
    (publicToken: string, metadata: PlaidLinkOnSuccessMetadata) => {
      setStatus("Syncing balances and categorized transactions...");

      startTransition(async () => {
        const response = await fetch("/api/plaid/exchange-public-token", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            publicToken,
            institutionName: metadata.institution?.name ?? undefined,
          }),
        });

        const data = await response.json();

        if (!response.ok) {
          setStatus(data.error ?? "Plaid sync failed.");
          return;
        }

        if (Array.isArray(data.transactions)) {
          for (const t of data.transactions) {
            await saveTransaction(
              {
                type: t.type === "income" ? "income" : "expense",
                amount: Number(t.amount) || 0,
                currency: t.currency || "USD",
                date: t.date,
                name: t.name,
                merchantName: t.merchantName,
                category: t.category || "OTHER",
                paymentMethod: "Bank Transfer",
                tags: ["plaid"],
                priority: "normal",
                recurring: false,
                isInterest: false,
              },
              { source: "plaid" }
            );
          }
          refreshWorkspace();
        }

        setStatus(
          `Synced ${data.accountsSynced} accounts and ${data.transactionsSynced} transactions.`,
        );
      });
    },
    [refreshWorkspace],
  );

  const fallbackValue = useMemo<PlaidLinkContextValue>(
    () => ({
      open: () => {},
      ready: false,
      isPending,
      status,
      canConnect,
      mode,
    }),
    [isPending, status, canConnect, mode],
  );

  if (canConnect && linkToken) {
    return (
      <PlaidSdkBridge
        linkToken={linkToken}
        canConnect={canConnect}
        mode={mode}
        status={status}
        isPending={isPending}
        onSuccess={onSuccess}
      >
        {children}
      </PlaidSdkBridge>
    );
  }

  return <PlaidLinkContext.Provider value={fallbackValue}>{children}</PlaidLinkContext.Provider>;
}
