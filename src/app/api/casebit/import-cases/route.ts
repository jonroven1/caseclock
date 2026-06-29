/**
 * POST /api/casebit/import-cases - Import cases from CaseBit into CaseClock
 */

import { NextRequest, NextResponse } from "next/server";
import { getUserIdFromRequest } from "@/lib/api";
import { isCasebitConfigured } from "@/lib/casebit-admin";
import { getCases, saveCase } from "@/lib/data-store";
import {
  importCasebitCasesToClock,
  listCasebitCases,
} from "@/lib/casebit-sync";

export async function POST(request: NextRequest) {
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
    const existing = await getCases(userId);
    const casebitCases = await listCasebitCases();
    const { imported, skipped } = await importCasebitCasesToClock(
      userId,
      existing,
      casebitCases
    );

    for (const c of imported) {
      await saveCase(c);
    }

    return NextResponse.json({
      success: true,
      imported: imported.length,
      skipped,
      cases: imported,
    });
  } catch (err) {
    console.error("CaseBit import error:", err);
    return NextResponse.json(
      { error: "Failed to import CaseBit cases" },
      { status: 500 }
    );
  }
}
