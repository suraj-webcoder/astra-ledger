import { NextResponse } from "next/server";
import { z } from "zod";

import { exchangePublicTokenAndSync } from "@/lib/plaid";
import { isPlaidConfigured } from "@/lib/env";

const exchangeSchema = z.object({
  publicToken: z.string().min(1),
  institutionName: z.string().max(120).optional(),
});

export async function POST(request: Request) {
  if (!isPlaidConfigured) {
    return NextResponse.json(
      {
        error: "Plaid credentials are required for external bank sync.",
      },
      { status: 503 },
    );
  }

  try {
    const body = await request.json();
    const parsed = exchangeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Missing or invalid publicToken in request body." },
        { status: 400 },
      );
    }

    const result = await exchangePublicTokenAndSync(parsed.data);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Unable to exchange public token.",
      },
      { status: 500 },
    );
  }
}
