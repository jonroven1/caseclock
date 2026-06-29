/**
 * GET /api/casebit/cases - List active cases from CaseBit
 */

import { NextRequest, NextResponse } from "next/server";
import { getUserIdFromRequest } from "@/lib/api";
import { isCasebitConfigured } from "@/lib/casebit-admin";
import { listCasebitCases } from "@/lib/casebit-sync";

export async function GET(request: NextRequest) {
  const userId = getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isCasebitConfigured()) {
    return NextResponse.json(
      { error: "CaseBit not configured" },
      { status: 503 }
    );
  }

  try {
    const cases = await listCasebitCases();
    return NextResponse.json({ cases, count: cases.length });
  } catch (err) {
    console.error("CaseBit cases error:", err);
    return NextResponse.json(
      { error: "Failed to fetch CaseBit cases" },
      { status: 500 }
    );
  }
}
