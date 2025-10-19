import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getPrintUrl, getFileName } from "./download.js";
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
