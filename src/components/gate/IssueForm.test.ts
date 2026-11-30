import { describe, expect, it } from "vitest";
import { issueSlug } from "./IssueForm";

describe("issueSlug（issue のフォルダ名は自動）", () => {
  it("タイトルから作れればそれ", () => {
    expect(issueSlug("Try few-shot")).toBe("try-few-shot");
  });

  it("日本語だけのタイトルなど作れなければ issue", () => {
    expect(issueSlug("例示も試したい")).toBe("issue");
    expect(issueSlug("")).toBe("issue");
  });
});
