/**
 * GET /api/casebit/status - CaseBit connection status
 */

import { NextRequest, NextResponse } from "next/server";
import { getUserIdFromRequest } from "@/lib/api";
import {
  isCasebitConfigured,
  testCasebitConnection,
} from "@/lib/casebit-admin";

export async function GET(request: NextRequest) {
  const userId = getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const configured = isCasebitConfigured();
  if (!configured) {
    return NextResponse.json({
      configured: false,
      connected: false,
      message:
        "Add CASEBIT_ADMIN_CLIENT_EMAIL and CASEBIT_ADMIN_PRIVATE_KEY to enable CaseBit sync",
    });
  }

  const test = await testCasebitConnection();
  return NextResponse.json({
    configured: true,
    connected: test.ok,
    projectId: test.projectId,
    error: test.error,
  });
}
