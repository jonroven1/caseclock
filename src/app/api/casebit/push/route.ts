/**
 * POST /api/casebit/push?date=YYYY-MM-DD
 * Push approved time entries for a date to CaseBit
 * Body (optional): { entryIds?: string[] }
 */

import { NextRequest, NextResponse } from "next/server";
import { getUserIdFromRequest } from "@/lib/api";
import { isCasebitConfigured } from "@/lib/casebit-admin";
import {
  getCases,
  getSettings,
  getTimeEntries,
  saveTimeEntry,
} from "@/lib/data-store";
import { getOutlookTokens } from "@/lib/outlook-store";
import { pushTimeEntriesToCasebit } from "@/lib/casebit-sync";

function resolveLoggedBy(
  settings: Awaited<ReturnType<typeof getSettings>>,
  outlookEmail?: string
): string {
  return (
    settings.casebitLoggedBy?.trim() ||
    process.env.CASEBIT_LOGGED_BY?.trim() ||
    outlookEmail?.trim() ||
    settings.userEmail?.trim() ||
    "CaseClock"
  );
}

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

  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  if (!date) {
    return NextResponse.json(
      { error: "Missing date parameter (YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  let entryIds: string[] | undefined;
  try {
    const body = await request.json().catch(() => ({}));
    if (Array.isArray(body.entryIds)) {
      entryIds = body.entryIds as string[];
    }
  } catch {
    /* empty body is fine */
  }

  try {
    const [entries, cases, settings, outlook] = await Promise.all([
      getTimeEntries(userId, date),
      getCases(userId),
      getSettings(userId),
      getOutlookTokens(userId, request),
    ]);

    let toPush = entries.filter((e) => e.billable);
    if (entryIds?.length) {
      const idSet = new Set(entryIds);
      toPush = toPush.filter((e) => idSet.has(e.id));
    }

    const loggedBy = resolveLoggedBy(settings, outlook?.email);
    const results = await pushTimeEntriesToCasebit(toPush, cases, loggedBy);

    const now = new Date().toISOString();
    for (const r of results) {
      if (!r.success || !r.casebitId) continue;
      const entry = entries.find((e) => e.id === r.entryId);
      if (!entry) continue;
      await saveTimeEntry({
        ...entry,
        casebitSyncId: r.casebitId,
        casebitSyncedAt: now,
        updatedAt: now,
      });
    }

    const pushed = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success);

    return NextResponse.json({
      success: true,
      date,
      pushed,
      failed: failed.length,
      results,
    });
  } catch (err) {
    console.error("CaseBit push error:", err);
    return NextResponse.json(
      { error: "Failed to push entries to CaseBit" },
      { status: 500 }
    );
  }
}
