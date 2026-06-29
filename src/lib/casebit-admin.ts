/**
 * Firebase Admin client for CaseBit (casebit.ai / case-manager-app).
 * Uses CASEBIT_ADMIN_* env vars, separate from CaseClock's Firebase project.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

let casebitDb: import("@google-cloud/firestore").Firestore | null = null;

type Cred = { projectId: string; clientEmail: string; privateKey: string };

function normalizePrivateKey(raw: string): string {
  return raw.replace(/\\n/g, "\n");
}

function loadCredentialFromRepoJson(): Cred | null {
  const rel = process.env.CASEBIT_ADMIN_SDK_JSON_PATH?.trim();
  if (!rel) return null;
  try {
    const full = join(process.cwd(), rel);
    if (!existsSync(full)) return null;
    const j = JSON.parse(readFileSync(full, "utf8")) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    const projectId = j.project_id ?? "";
    const clientEmail = j.client_email ?? "";
    const privateKey = j.private_key ?? "";
    if (!projectId || !clientEmail || !privateKey) return null;
    return { projectId, clientEmail, privateKey };
  } catch {
    return null;
  }
}

function resolveCredentials(): Cred | null {
  const fromFile = loadCredentialFromRepoJson();
  const projectId =
    process.env.CASEBIT_ADMIN_PROJECT_ID?.trim() ||
    fromFile?.projectId ||
    "case-manager-app";
  const clientEmail =
    process.env.CASEBIT_ADMIN_CLIENT_EMAIL?.trim() ||
    fromFile?.clientEmail ||
    "";
  const pkEnv = process.env.CASEBIT_ADMIN_PRIVATE_KEY?.trim();
  const privateKey = pkEnv
    ? normalizePrivateKey(pkEnv)
    : fromFile?.privateKey
      ? normalizePrivateKey(fromFile.privateKey)
      : "";
  if (!clientEmail || !privateKey) return null;
  return { projectId, clientEmail, privateKey };
}

export function isCasebitConfigured(): boolean {
  return resolveCredentials() !== null;
}

async function initCasebitAdmin(): Promise<typeof casebitDb> {
  if (casebitDb) return casebitDb;
  const cred = resolveCredentials();
  if (!cred) return null;
  try {
    const { getApps, initializeApp, cert } = await import("firebase-admin/app");
    const { getFirestore } = await import("firebase-admin/firestore");

    const appName = "casebit";
    const existing = getApps().find((a) => a.name === appName);
    if (existing) {
      casebitDb = getFirestore(existing);
      return casebitDb;
    }

    const app = initializeApp(
      {
        projectId: cred.projectId,
        credential: cert({
          projectId: cred.projectId,
          clientEmail: cred.clientEmail,
          privateKey: cred.privateKey,
        }),
      },
      appName
    );
    casebitDb = getFirestore(app);
    try {
      casebitDb.settings({ ignoreUndefinedProperties: true });
    } catch {
      /* settings() may only apply once per process */
    }
    return casebitDb;
  } catch (e) {
    console.warn("CaseBit Admin init failed:", e);
    return null;
  }
}

export async function getCasebitDb() {
  return initCasebitAdmin();
}

/** Verify we can read from CaseBit Firestore */
export async function testCasebitConnection(): Promise<{
  ok: boolean;
  projectId?: string;
  error?: string;
}> {
  const cred = resolveCredentials();
  if (!cred) {
    return { ok: false, error: "CaseBit credentials not configured" };
  }
  const db = await getCasebitDb();
  if (!db) {
    return { ok: false, error: "Failed to initialize CaseBit Firestore" };
  }
  try {
    await db.collection("cases").limit(1).get();
    return { ok: true, projectId: cred.projectId };
  } catch (e) {
    return {
      ok: false,
      projectId: cred.projectId,
      error: e instanceof Error ? e.message : "Connection test failed",
    };
  }
}
