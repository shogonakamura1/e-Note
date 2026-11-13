import { describe, expect, it } from "vitest";
import { isValidSlug, suggestSlug } from "./slug";

describe("suggestSlug", () => {
  it("lowercases alphanumerics", () => {
    expect(suggestSlug("Baseline2")).toBe("baseline2");
  });

  it("collapses runs of symbols and spaces into one hyphen", () => {
    expect(suggestSlug("temp   low!!  v2")).toBe("temp-low-v2");
    expect(suggestSlug("a_b/c.d")).toBe("a-b-c-d");
  });

  it("strips leading and trailing hyphens", () => {
    expect(suggestSlug("  --Hello World--  ")).toBe("hello-world");
  });

  it("cuts at 40 characters without leaving a trailing hyphen", () => {
    const slug = suggestSlug("a".repeat(60));
    expect(slug).toBe("a".repeat(40));
    const cut = suggestSlug(`${"a".repeat(39)} b`);
    expect(cut).toBe("a".repeat(39));
    expect(isValidSlug(cut)).toBe(true);
  });

  it("returns an empty string for Japanese-only titles", () => {
    expect(suggestSlug("温度を下げる")).toBe("");
    expect(suggestSlug("")).toBe("");
    expect(suggestSlug("!!!")).toBe("");
  });

  it("keeps the ASCII part of mixed titles", () => {
    expect(suggestSlug("temperatureを下げる v2")).toBe("temperature-v2");
  });

  it("always yields either an empty string or a valid slug", () => {
    for (const title of ["Hello", "日本語 test", "  x ", "-a-", "A".repeat(100), "é1"]) {
      const slug = suggestSlug(title);
      expect(slug === "" || isValidSlug(slug)).toBe(true);
    }
  });
});

describe("isValidSlug", () => {
  it("accepts lowercase alphanumerics and inner hyphens", () => {
    expect(isValidSlug("temp-low")).toBe(true);
    expect(isValidSlug("0")).toBe(true);
  });

  it("rejects empty, uppercase, leading hyphen and too long values", () => {
    expect(isValidSlug("")).toBe(false);
    expect(isValidSlug("Temp")).toBe(false);
    expect(isValidSlug("-a")).toBe(false);
    expect(isValidSlug("a".repeat(41))).toBe(false);
    expect(isValidSlug("a".repeat(40))).toBe(true);
  });
});
