/**
 * GET /api/casebit/settings - Read CaseBit sync preferences
 * PATCH /api/casebit/settings - Update CaseBit sync preferences
 */

import { NextRequest, NextResponse } from "next/server";
import { getUserIdFromRequest } from "@/lib/api";
import { getSettings, saveSettings } from "@/lib/data-store";

export async function GET(request: NextRequest) {
  const userId = getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = await getSettings(userId);
  return NextResponse.json({
    casebitLoggedBy: settings.casebitLoggedBy ?? "",
    casebitAutoPush: settings.casebitAutoPush !== false,
  });
}

export async function PATCH(request: NextRequest) {
  const userId = getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const settings = await getSettings(userId);
    const updated = {
      ...settings,
      ...(typeof body.casebitLoggedBy === "string"
        ? { casebitLoggedBy: body.casebitLoggedBy.trim() || undefined }
        : {}),
      ...(typeof body.casebitAutoPush === "boolean"
        ? { casebitAutoPush: body.casebitAutoPush }
        : {}),
    };
    await saveSettings(updated);
    return NextResponse.json({ success: true, settings: updated });
  } catch (err) {
    console.error("CaseBit settings error:", err);
    return NextResponse.json(
      { error: "Failed to save CaseBit settings" },
      { status: 500 }
    );
  }
}
