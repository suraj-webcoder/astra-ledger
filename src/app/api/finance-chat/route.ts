import { NextResponse } from "next/server";

import { createFinanceChatResponseStream } from "@/lib/finance-chat-llm";
import { getFinanceCopilotContextJson } from "@/lib/finance-copilot-context";
import { getLlmConfig } from "@/lib/llm-config";

export const runtime = "nodejs";
export const maxDuration = 120;

type ChatMessage = { role: "user" | "assistant" | "system"; content: string };

const SYSTEM_TEMPLATE = `You are **Astra Copilot** - a Finance-GPT assistant inside the user's offline-first Astra Ledger sketchbook.

## Data you receive
1. **CURRENT_FINANCIAL_CONTEXT** - Privacy-minimized JSON snapshot from the user's active notebook: personal cashflow, runway, budgets, goals, recurring commitments, lending receivables/payables, and counterparty summaries (phone numbers, emails, raw attachments, and secret backup fields are omitted).
2. **Tools** - Read-only analytical tools for personal cashflow (spending, income, category breakdowns, month comparisons) AND personal lending (who owes me, whom I owe, counterparty lookups, overdue/upcoming dues). **Prefer tools** so numbers are exact. Never claim to perform mutations yourself—direct the user to Quick Add or the Ledger tab if they want to record an edit.

## Conventions
- **Amounts:** Personal finance chart amounts may use positive = outflow/expense and negative = inflow/income; lending totals in \`lending_summary\` are explicitly labeled \`receivableRemaining\` (owed to user) vs \`payableRemaining\` (user owes).
- **Markdown:** Always answer in **GitHub-flavored Markdown**: \`##\` / \`###\` headings, **bold** for key figures, bullet lists, and tables when comparing categories, counterparties, or months.
- **Advice:** Educational only - not tax, legal, or personalized investment advice.

CURRENT_FINANCIAL_CONTEXT:
`;

function sanitizeMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const out: ChatMessage[] = [];

  for (const item of raw.slice(-24)) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const role = (item as { role?: string }).role;
    const content = (item as { content?: string }).content;
    if ((role === "user" || role === "assistant") && typeof content === "string") {
      const trimmed = content.trim();
      if (trimmed.length === 0) {
        continue;
      }
      out.push({ role, content: trimmed.slice(0, 12_000) });
    }
  }

  return out;
}

export async function POST(request: Request) {
  const llm = getLlmConfig();
  if (!llm) {
    return NextResponse.json(
      {
        error:
          "No LLM API key. For a free tier, set GROQ_API_KEY (see https://console.groq.com). Or use OPENAI_API_KEY / LLM_BASE_URL + LLM_API_KEY.",
      },
      { status: 503 },
    );
  }

  let body: { messages?: unknown; extraContext?: unknown; workspaceSnapshot?: unknown };
  try {
    body = (await request.json()) as {
      messages?: unknown;
      extraContext?: unknown;
      workspaceSnapshot?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const messages = sanitizeMessages(body.messages);
  if (messages.length === 0) {
    return NextResponse.json({ error: "Send at least one user message." }, { status: 400 });
  }

  const last = messages[messages.length - 1];
  if (last.role !== "user") {
    return NextResponse.json({ error: "Last message must be from the user." }, { status: 400 });
  }

  let extra = "";
  if (typeof body.extraContext === "string" && body.extraContext.trim()) {
    extra = `\n\nUSER_VISIBLE_HINT (user-described UI or question focus):\n${body.extraContext.trim().slice(0, 4000)}`;
  }

  const { json: contextJson, snapshot } = getFinanceCopilotContextJson(body.workspaceSnapshot);
  const systemContent = SYSTEM_TEMPLATE + contextJson + extra;

  const userHistory = messages.map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));

  const stream = await createFinanceChatResponseStream(systemContent, userHistory, snapshot);

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
