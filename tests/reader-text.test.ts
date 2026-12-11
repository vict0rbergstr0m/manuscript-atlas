import { describe, expect, it } from "vitest";
import { readerMarkdown, readerText } from "../lib/reader-text";

describe("readerMarkdown", () => {
  it("removes front matter and editorial comments but keeps line breaks", () => {
    expect(readerMarkdown("﻿---\ndraft: 2\n---\nThe lamp %%cut\nthis%% glowed."))
      .toBe("The lamp \n glowed.");
  });

  it("keeps comment markers inside code and unclosed comments", () => {
    const code = "`%%kept%%`\n\n```\n%%also kept%%\n```\n";
    expect(readerMarkdown(code)).toBe(code);
    expect(readerMarkdown("Half %% open.")).toBe("Half %% open.");
  });
});

describe("readerText", () => {
  const markdown = "# The Pier\n\nAda *waved* at [[bo-tan|Bo]] and\n[[Cy]]. %%secret%%\n\n`hidden`";

  it("returns the visible prose without headings, comments, or code", () => {
    expect(readerText(markdown).trim()).toBe("Ada waved at Bo and Cy.");
  });

  it("includes headings on request", () => {
    expect(readerText(markdown, true)).toContain("The Pier\nAda waved");
  });
});
