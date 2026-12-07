import {
  Configuration,
  CountryCode,
  PlaidApi,
  PlaidEnvironments,
  Products,
  type RemovedTransaction,
  type TransactionsSyncResponse,
} from "plaid";

import { env, isPlaidConfigured } from "@/lib/env";
import { toMinorUnitsInt } from "@/lib/money";

const plaidEnvironmentMap: Record<string, string> = {
  sandbox: PlaidEnvironments.sandbox,
  development: PlaidEnvironments.development,
  production: PlaidEnvironments.production,
};

export function getPlaidClient() {
  if (!isPlaidConfigured) {
    throw new Error("Plaid credentials are missing.");
  }

  const configuration = new Configuration({
    basePath: plaidEnvironmentMap[env.plaidEnv] ?? PlaidEnvironments.sandbox,
    baseOptions: {
      headers: {
        "PLAID-CLIENT-ID": env.plaidClientId,
        "PLAID-SECRET": env.plaidSecret,
      },
    },
  });

  return new PlaidApi(configuration);
}

export async function createLinkToken() {
  const client = getPlaidClient();

  const response = await client.linkTokenCreate({
    user: {
      client_user_id: `astra-ledger-${Date.now()}`,
    },
    client_name: "Astra Ledger",
    language: "en",
    country_codes: [CountryCode.Us],
    products: [Products.Transactions],
    webhook: env.plaidWebhookUrl || undefined,
  });

  return response.data;
}

export async function exchangePublicTokenAndSync(input: {
  publicToken: string;
  institutionName?: string;
}) {
  const client = getPlaidClient();
  const exchange = await client.itemPublicTokenExchange({
    public_token: input.publicToken,
  });

  const accessToken = exchange.data.access_token;
  const itemId = exchange.data.item_id;

  const balancesResponse = await client.accountsBalanceGet({
    access_token: accessToken,
  });

  const synced = await syncTransactions(accessToken);

  const normalizedTransactions = [...synced.added, ...synced.modified].map((transaction) => {
    const cur = transaction.iso_currency_code ?? "USD";
    const isInflow = transaction.amount < 0;
    const absAmount = Math.abs(transaction.amount);
    return {
      plaidTransactionId: transaction.transaction_id,
      type: isInflow ? ("income" as const) : ("expense" as const),
      amount: absAmount,
      amountMinor: toMinorUnitsInt(absAmount, cur),
      currency: cur,
      date: transaction.date,
      name: transaction.name,
      merchantName: transaction.merchant_name ?? undefined,
      category:
        transaction.personal_finance_category?.primary ??
        transaction.category?.[0] ??
        "OTHER",
      pending: transaction.pending,
      source: "plaid" as const,
    };
  });

  return {
    accountsSynced: balancesResponse.data.accounts.length,
    transactionsSynced: normalizedTransactions.length,
    itemId,
    institutionName: input.institutionName ?? null,
    transactions: normalizedTransactions,
    removedIds: synced.removed.map((r) => r.transaction_id),
  };
}

async function syncTransactions(accessToken: string) {
  const added: TransactionsSyncResponse["added"] = [];
  const modified: TransactionsSyncResponse["modified"] = [];
  const removed: RemovedTransaction[] = [];
  let hasMore = true;
  let cursor: string | undefined;

  while (hasMore) {
    const response = await getPlaidClient().transactionsSync({
      access_token: accessToken,
      cursor,
      count: 100,
    });

    added.push(...response.data.added);
    modified.push(...response.data.modified);
    removed.push(...response.data.removed);
    cursor = response.data.next_cursor;
    hasMore = response.data.has_more;
  }

  return { added, modified, removed, cursor };
}
