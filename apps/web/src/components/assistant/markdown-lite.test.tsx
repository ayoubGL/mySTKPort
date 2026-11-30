import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MarkdownLite } from "./markdown-lite";

describe("MarkdownLite", () => {
  it("renders bold, headings and bullet lists without raw HTML", () => {
    const markup = renderToStaticMarkup(
      <MarkdownLite
        text={"**What changed**\n\n- One **fact**\n- <script>alert('x')</script>\n\nPlain & calm."}
      />,
    );
    expect(markup).toContain("<h3");
    expect(markup).toContain("<strong");
    expect(markup).toContain("<ul");
    expect(markup).toContain("&lt;script&gt;");
    expect(markup).not.toContain("<script>");
  });

  it("preserves line breaks inside paragraphs", () => {
    const markup = renderToStaticMarkup(<MarkdownLite text={"First line\nSecond line"} />);
    expect(markup).toContain("First line");
    expect(markup).toContain("<br");
  });
});
