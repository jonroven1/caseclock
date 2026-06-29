/**
 * Tests for CaseBit sync helpers
 */

import { describe, it, expect } from "vitest";
import {
  formatCasebitDuration,
  toCasebitTime,
  deriveCasebitCategory,
  buildCasebitTimeEntry,
  resolveCasebitCaseId,
} from "../casebit-sync";
import type { Case, TimeEntry } from "@/types";

describe("formatCasebitDuration", () => {
  it("formats decimal hours as Xh Ym", () => {
    expect(formatCasebitDuration(0.1)).toBe("0h 6m");
    expect(formatCasebitDuration(1.5)).toBe("1h 30m");
    expect(formatCasebitDuration(2)).toBe("2h 0m");
  });
});

describe("toCasebitTime", () => {
  it("extracts HH:mm from ISO string", () => {
    const t = toCasebitTime("2024-03-10T14:30:00.000Z");
    expect(t).toMatch(/^\d{2}:\d{2}$/);
  });

  it("returns HH:mm when already formatted", () => {
    expect(toCasebitTime("09:15:00")).toBe("09:15");
  });
});

describe("deriveCasebitCategory", () => {
  it("categorizes by keywords", () => {
    expect(deriveCasebitCategory("Email reply to client")).toBe("Email");
    expect(deriveCasebitCategory("Phone call with opposing counsel")).toBe(
      "Phone"
    );
    expect(deriveCasebitCategory("Court hearing appearance")).toBe("Court");
    expect(deriveCasebitCategory("General review")).toBe("Other");
  });
});

describe("buildCasebitTimeEntry", () => {
  it("maps CaseClock entry to CaseBit payload shape", () => {
    const entry: TimeEntry = {
      id: "te_1",
      userId: "u1",
      caseId: "c1",
      date: "2024-03-10",
      startTime: "2024-03-10T09:00:00.000Z",
      endTime: "2024-03-10T09:06:00.000Z",
      durationHoursTenths: 0.1,
      description: "Email reply to client",
      billable: true,
      createdAt: "2024-03-10",
      updatedAt: "2024-03-10",
    };
    const payload = buildCasebitTimeEntry(entry, "jon@example.com");
    expect(payload.loggedBy).toBe("jon@example.com");
    expect(payload.date).toBe("2024-03-10");
    expect(payload.durationDecimal).toBe(0.1);
    expect(payload.duration).toBe("0h 6m");
    expect(payload.source).toBe("caseclock");
    expect(payload.caseclockEntryId).toBe("te_1");
    expect(payload.category).toBe("Email");
  });
});

describe("resolveCasebitCaseId", () => {
  it("uses caseId field as CaseBit document id", () => {
    const c: Case = {
      id: "cb_123",
      userId: "u1",
      caseName: "Test",
      matterNumber: "2024-1",
      clientName: "Client",
      caseId: "firestore-doc-id",
      status: "active",
      createdAt: "",
    };
    expect(resolveCasebitCaseId(c)).toBe("firestore-doc-id");
  });

  it("returns null when caseId not set", () => {
    const c: Case = {
      id: "1000001",
      userId: "u1",
      caseName: "Test",
      matterNumber: "2024-1",
      clientName: "Client",
      status: "active",
      createdAt: "",
    };
    expect(resolveCasebitCaseId(c)).toBeNull();
  });
});
