/**
 * Sync approved CaseClock time entries to CaseBit (casebit.ai).
 * CaseBit stores entries at cases/{caseId}/timeEntries in Firestore.
 */

import { FieldValue } from "firebase-admin/firestore";
import { getCasebitDb, isCasebitConfigured } from "@/lib/casebit-admin";
import type { Case, TimeEntry } from "@/types";

export interface CasebitCase {
  id: string;
  caseName: string;
  caseNumber: string;
  clientName: string;
  clientFirstName?: string;
  clientLastName?: string;
  defendantName?: string;
  status?: string;
  archived?: boolean;
}

export interface CasebitTimeEntryPayload {
  loggedBy: string;
  date: string;
  description: string;
  durationDecimal: number;
  duration: string;
  startTime: string;
  stopTime: string;
  category: string;
  source: "caseclock";
  billable: boolean;
  caseclockEntryId: string;
  createdAt: ReturnType<typeof FieldValue.serverTimestamp>;
  updatedAt: ReturnType<typeof FieldValue.serverTimestamp>;
}

/** Format hours as "Xh Ym" (matches CaseBit display) */
export function formatCasebitDuration(hours: number): string {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${m}m`;
}

/** Extract HH:mm from ISO or time string */
export function toCasebitTime(value: string): string {
  if (!value) return "";
  if (/^\d{2}:\d{2}/.test(value)) return value.slice(0, 5);
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Derive a simple category from description (CaseBit defaults to "Other") */
export function deriveCasebitCategory(description: string): string {
  const d = description.toLowerCase();
  if (d.includes("email") || d.includes("correspondence")) return "Email";
  if (d.includes("call") || d.includes("phone")) return "Phone";
  if (d.includes("court") || d.includes("hearing") || d.includes("appearance"))
    return "Court";
  if (d.includes("deposition") || d.includes("mediation")) return "Deposition";
  if (d.includes("travel")) return "Travel";
  if (d.includes("research") || d.includes("draft")) return "Research/Drafting";
  return "Other";
}

export function buildCasebitTimeEntry(
  entry: TimeEntry,
  loggedBy: string
): Omit<CasebitTimeEntryPayload, "createdAt" | "updatedAt"> {
  const hours = entry.durationHoursTenths;
  return {
    loggedBy,
    date: entry.date,
    description: entry.description,
    durationDecimal: hours,
    duration: formatCasebitDuration(hours),
    startTime: toCasebitTime(entry.startTime),
    stopTime: toCasebitTime(entry.endTime),
    category: deriveCasebitCategory(entry.description),
    source: "caseclock",
    billable: entry.billable,
    caseclockEntryId: entry.id,
  };
}

/** Resolve CaseBit case document ID from a CaseClock case */
export function resolveCasebitCaseId(caseData: Case): string | null {
  return caseData.caseId?.trim() || null;
}

function mapCasebitCase(id: string, data: Record<string, unknown>): CasebitCase {
  const clientFirstName = String(data.clientFirstName ?? "").trim();
  const clientLastName = String(data.clientLastName ?? "").trim();
  const clientName =
    clientLastName && clientFirstName
      ? `${clientLastName}, ${clientFirstName}`
      : String(data.clientName ?? data.name ?? "").trim();

  return {
    id,
    caseName: String(data.caseName ?? clientName ?? `Case ${id}`),
    caseNumber: String(data.caseNumber ?? "").trim(),
    clientName,
    clientFirstName: clientFirstName || undefined,
    clientLastName: clientLastName || undefined,
    defendantName: data.defendantName
      ? String(data.defendantName)
      : undefined,
    status: data.status ? String(data.status) : undefined,
    archived: data.archived === true,
  };
}

export async function listCasebitCases(): Promise<CasebitCase[]> {
  const db = await getCasebitDb();
  if (!db) return [];
  const snap = await db.collection("cases").get();
  return snap.docs
    .map((d) => mapCasebitCase(d.id, d.data() as Record<string, unknown>))
    .filter((c) => !c.archived)
    .sort((a, b) => a.caseName.localeCompare(b.caseName));
}

export async function importCasebitCasesToClock(
  userId: string,
  existingCases: Case[],
  casebitCases: CasebitCase[]
): Promise<{ imported: Case[]; skipped: number }> {
  const existingByCasebitId = new Map(
    existingCases
      .filter((c) => c.caseId)
      .map((c) => [c.caseId!, c])
  );
  const existingByNumber = new Map(
    existingCases
      .filter((c) => c.caseNumber || c.matterNumber)
      .map((c) => [c.caseNumber || c.matterNumber, c])
  );

  const imported: Case[] = [];

  for (const cb of casebitCases) {
    if (existingByCasebitId.has(cb.id)) {
      continue;
    }
    if (cb.caseNumber && existingByNumber.has(cb.caseNumber)) {
      continue;
    }

    const defendant = cb.defendantName ?? "";
    const clientFirst = cb.clientFirstName ?? cb.clientName.split(" ")[0] ?? "";
    const clientLast =
      cb.clientLastName ??
      cb.clientName.split(" ").slice(1).join(" ") ??
      "";
    const caseName =
      defendant && cb.clientName
        ? `${cb.clientName} v. ${defendant}`
        : cb.caseName;

    imported.push({
      id: `cb_${cb.id}`,
      userId,
      caseName,
      matterNumber: cb.caseNumber,
      caseNumber: cb.caseNumber,
      clientName: cb.clientName,
      clientFirstName: clientFirst || undefined,
      clientLastName: clientLast || undefined,
      defendantName: defendant || undefined,
      caseId: cb.id,
      status: "active",
      createdAt: new Date().toISOString(),
    });
  }

  return { imported, skipped: casebitCases.length - imported.length };
}

export interface PushResult {
  entryId: string;
  success: boolean;
  casebitId?: string;
  error?: string;
}

export async function pushTimeEntryToCasebit(
  entry: TimeEntry,
  caseData: Case,
  loggedBy: string
): Promise<PushResult> {
  if (!isCasebitConfigured()) {
    return { entryId: entry.id, success: false, error: "CaseBit not configured" };
  }

  const casebitCaseId = resolveCasebitCaseId(caseData);
  if (!casebitCaseId) {
    return {
      entryId: entry.id,
      success: false,
      error: `Case "${caseData.caseName}" has no CaseBit case ID (set caseId when importing)`,
    };
  }

  const db = await getCasebitDb();
  if (!db) {
    return { entryId: entry.id, success: false, error: "CaseBit DB unavailable" };
  }

  try {
    const caseRef = db.collection("cases").doc(casebitCaseId);
    const caseSnap = await caseRef.get();
    if (!caseSnap.exists) {
      return {
        entryId: entry.id,
        success: false,
        error: `CaseBit case ${casebitCaseId} not found`,
      };
    }

    const existing = await caseRef
      .collection("timeEntries")
      .where("caseclockEntryId", "==", entry.id)
      .limit(1)
      .get();

    if (!existing.empty) {
      return {
        entryId: entry.id,
        success: true,
        casebitId: existing.docs[0].id,
      };
    }

    const payload = buildCasebitTimeEntry(entry, loggedBy);
    const docRef = await caseRef.collection("timeEntries").add({
      ...payload,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { entryId: entry.id, success: true, casebitId: docRef.id };
  } catch (e) {
    return {
      entryId: entry.id,
      success: false,
      error: e instanceof Error ? e.message : "Push failed",
    };
  }
}

export async function pushTimeEntriesToCasebit(
  entries: TimeEntry[],
  cases: Case[],
  loggedBy: string
): Promise<PushResult[]> {
  const caseMap = new Map(cases.map((c) => [c.id, c]));
  const results: PushResult[] = [];

  for (const entry of entries) {
    const caseData = caseMap.get(entry.caseId);
    if (!caseData) {
      results.push({
        entryId: entry.id,
        success: false,
        error: "Case not found",
      });
      continue;
    }
    if (!entry.billable) {
      results.push({
        entryId: entry.id,
        success: false,
        error: "Skipped non-billable entry",
      });
      continue;
    }
    results.push(await pushTimeEntryToCasebit(entry, caseData, loggedBy));
  }

  return results;
}
