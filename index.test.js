import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getPrintUrl, getFileName, getExistingPdfs } from "./download.js";
import fs from "fs";
import path from "path";

describe("getPrintUrl", () => {
  it("should convert a regular URL to print URL", () => {
    const url = "https://www.veganricha.com/creamy-tortellini-soup/";
    const result = getPrintUrl(url);
    expect(result).toBe(
      "https://www.veganricha.com/wprm_print/creamy-tortellini-soup",
    );
  });

  it("should handle URLs without trailing slash", () => {
    const url = "https://www.veganricha.com/marry-me-tofu";
    const result = getPrintUrl(url);
    expect(result).toBe("https://www.veganricha.com/wprm_print/marry-me-tofu");
  });

  it("should handle URLs with query parameters", () => {
    const url = "https://www.veganricha.com/some-recipe/?utm_source=test";
    const result = getPrintUrl(url);
    expect(result).toBe(
      "https://www.veganricha.com/wprm_print/some-recipe?utm_source=test",
    );
  });

  it("should extract the last path segment as the slug", () => {
    const url = "https://www.veganricha.com/category/soups/amazing-soup/";
    const result = getPrintUrl(url);
    expect(result).toBe("https://www.veganricha.com/wprm_print/amazing-soup");
  });
});

describe("getFileName", () => {
  it("should extract filename from URL with trailing slash", () => {
    const url = "https://www.veganricha.com/creamy-tortellini-soup/";
    const result = getFileName(url);
    expect(result).toBe("creamy-tortellini-soup");
  });

  it("should extract filename from URL without trailing slash", () => {
    const url = "https://www.veganricha.com/marry-me-tofu";
    const result = getFileName(url);
    expect(result).toBe("marry-me-tofu");
  });

  it("should sanitize special characters and extract correct slug", () => {
    const url = "https://www.veganricha.com/recipe-with-special!@#$-chars/";
    const result = getFileName(url);
    // The getFileName function extracts the last path segment and sanitizes it
    // Special characters like !@#$ are replaced with underscores
    expect(result).toBe("recipe-with-special__");
  });

  it("should preserve alphanumeric characters and hyphens", () => {
    const url = "https://www.veganricha.com/recipe-123-abc/";
    const result = getFileName(url);
    expect(result).toBe("recipe-123-abc");
  });

  it("should handle URL with query parameters", () => {
    const url = "https://www.veganricha.com/some-recipe/?ref=test";
    const result = getFileName(url);
    expect(result).toBe("some-recipe");
  });
});

describe("getExistingPdfs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should return empty set if output directory does not exist", () => {
    vi.spyOn(fs, "existsSync").mockReturnValue(false);

    const result = getExistingPdfs();

    expect(result).toBeInstanceOf(Set);
    expect(result.size).toBe(0);
  });

  it("should return set of PDF filenames without extensions", () => {
    vi.spyOn(fs, "existsSync").mockReturnValue(true);
    vi.spyOn(fs, "readdirSync").mockReturnValue([
      "recipe-1.pdf",
      "recipe-2.pdf",
      "not-a-pdf.txt",
      "another-recipe.pdf",
    ]);

    const result = getExistingPdfs();

    expect(result).toBeInstanceOf(Set);
    expect(result.size).toBe(3);
    expect(result.has("recipe-1")).toBe(true);
    expect(result.has("recipe-2")).toBe(true);
    expect(result.has("another-recipe")).toBe(true);
    expect(result.has("not-a-pdf")).toBe(false);
  });

  it("should handle empty directory", () => {
    vi.spyOn(fs, "existsSync").mockReturnValue(true);
    vi.spyOn(fs, "readdirSync").mockReturnValue([]);

    const result = getExistingPdfs();

    expect(result).toBeInstanceOf(Set);
    expect(result.size).toBe(0);
  });

  it("should only include PDF files", () => {
    vi.spyOn(fs, "existsSync").mockReturnValue(true);
    vi.spyOn(fs, "readdirSync").mockReturnValue([
      "document.doc",
      "image.png",
      "recipe.pdf",
      "README.md",
    ]);

    const result = getExistingPdfs();

    expect(result.size).toBe(1);
    expect(result.has("recipe")).toBe(true);
  });
});
