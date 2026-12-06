import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FlowingMenu } from "./flowing-menu";

const items = [
  { text: "About the club", link: "/about" },
  { text: "Find an open issue", link: "#open-issues-heading" },
  { text: "Read contributor guide", link: "https://docs.github.com", target: "_blank" as const, rel: "noopener noreferrer" },
];

describe("FlowingMenu navigation", () => {
  it("keeps semantic, named navigation and real destinations without exposing duplicate marquee copy", () => {
    render(<FlowingMenu items={items} ariaLabel="Community pathways" />);
    expect(screen.getByRole("navigation", { name: "Community pathways" })).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(screen.getByRole("link", { name: /About the club/ })).toHaveAttribute("href", "/about");
    expect(screen.getByRole("link", { name: /Find an open issue/ })).toHaveAttribute("href", "#open-issues-heading");
    expect(screen.getByRole("link", { name: /Read contributor guide/ })).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("touch feedback never consumes the link's first activation", () => {
    render(<FlowingMenu items={items} ariaLabel="Pathways" />);
    const link = screen.getByRole("link", { name: /About the club/ });
    fireEvent.pointerDown(link, { pointerType: "touch", clientY: 10 });
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
    // The component must not cancel modified clicks (open in new tab).
    link.addEventListener("click", (event) => {
      expect(event.defaultPrevented).toBe(false);
      event.preventDefault(); // JSDOM has no navigation implementation.
    }, { once: true });
    fireEvent(link, click);
    expect(link).toHaveAttribute("href", "/about");
  });

  it("does not render empty navigation", () => {
    const { container } = render(<FlowingMenu items={[]} ariaLabel="Empty pathways" />);
    expect(container).toBeEmptyDOMElement();
  });
});
