import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CORE_TEAM_ROSTER } from "@/lib/core-team-roster";
import { CoreTeamSection } from "./core-team-section";

describe("CoreTeamSection", () => {
  it("renders all 7 core team officers and leaves Faculty Coordinator empty", () => {
    render(<CoreTeamSection />);

    expect(CORE_TEAM_ROSTER).toHaveLength(8);
    expect(screen.getByText("B V HITESH SAI")).toBeInTheDocument();
    expect(screen.getByText("TARUN N")).toBeInTheDocument();
    expect(screen.getByText("HARSHA B")).toBeInTheDocument();
    expect(screen.getByText("RAKSHITHA J K")).toBeInTheDocument();
    expect(screen.getByText("SHREEKAR BHAT A P")).toBeInTheDocument();
    expect(screen.getByText("YASHWANTH GOWDA H")).toBeInTheDocument();
    expect(screen.getByText("SIDDHARTH C")).toBeInTheDocument();
    expect(screen.getByText("Faculty Coordinator")).toBeInTheDocument();
    expect(screen.getByText("To be updated")).toBeInTheDocument();

    expect(screen.getByLabelText("B V HITESH SAI GitHub profile")).toHaveAttribute(
      "href",
      "https://github.com/Hiteshsai007",
    );
    expect(screen.getByAltText("B V HITESH SAI public profile avatar")).toHaveAttribute(
      "src",
      "https://avatars.githubusercontent.com/u/172893304?v=4",
    );
    expect(screen.getByLabelText("SIDDHARTH C GitHub profile")).toHaveAttribute(
      "href",
      "https://github.com/NizzyStark",
    );
  });
});
