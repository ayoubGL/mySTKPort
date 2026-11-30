import { describe, expect, it } from "vitest";

import {
  formatDate,
  formatNOK,
  formatPercent,
  formatShares,
  parseNumber,
  titleCase,
} from "@/lib/utils";

describe("Norwegian presentation helpers", () => {
  it("formats NOK with nb-NO grouping and the requested precision", () => {
    expect(formatNOK(51694.49, { decimals: 0 })).toContain("51");
    expect(formatNOK(51694.49, { decimals: 0 })).toContain("694");
    expect(formatNOK(1234.5)).toMatch(/1\s?234,50/);
  });

  it("formats signed values", () => {
    expect(formatNOK(500, { decimals: 0, signed: true })).toContain("+");
    expect(formatPercent(0.034, { decimals: 2 })).toMatch(/3,40\s?%/);
    expect(formatPercent(0.1, { decimals: 1, signed: true })).toContain("+");
  });

  it("parses strings safely", () => {
    expect(parseNumber("42.5")).toBe(42.5);
    expect(parseNumber("not a number")).toBe(0);
    expect(parseNumber(null)).toBe(0);
  });

  it("formats shares and dates deterministically", () => {
    expect(formatShares(12)).toMatch(/12/);
    expect(formatDate("2026-11-26", { month: "short", year: "numeric" })).toMatch(/2026/);
  });

  it("title-cases enum-like strings", () => {
    expect(titleCase("RED_FLAG")).toBe("Red Flag");
  });
});
