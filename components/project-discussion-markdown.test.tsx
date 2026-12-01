import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProjectDiscussionMarkdown } from "./project-discussion-markdown";

describe("ProjectDiscussionMarkdown", () => {
  it("renders supported Markdown and resolves teammate mentions", () => {
    render(
      <ProjectDiscussionMarkdown
        body={"**Ready** with `npm test` and [the docs](https://example.test/docs). @{71000000-0000-0000-0000-000000000001}"}
        memberNames={{ "71000000-0000-0000-0000-000000000001": "Ada" }}
      />,
    );

    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("npm test")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "the docs" })).toHaveAttribute(
      "href",
      "https://example.test/docs",
    );
    expect(screen.getByText(/@Ada/)).toBeInTheDocument();
  });

  it("does not interpret raw HTML or unsafe links as executable markup", () => {
    const { container } = render(
      <ProjectDiscussionMarkdown
        body={'<img src=x onerror="alert(1)"> [unsafe](javascript:alert(1))'}
        memberNames={{}}
      />,
    );

    expect(container.querySelector("img")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "unsafe" })).not.toBeInTheDocument();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });
});
