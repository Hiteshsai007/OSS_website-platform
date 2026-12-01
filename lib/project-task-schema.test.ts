import { describe, expect, it } from "vitest";
import {
  projectTaskCommentFormSchema,
  projectTaskFormSchema,
} from "./project-task-schema";

describe("project task form validation", () => {
  it("normalizes the title, assignee, date, and labels", () => {
    const task = projectTaskFormSchema.parse({
      title: "  Add contribution docs  ",
      description: "",
      status: "todo",
      priority: "medium",
      assignee_id: "",
      due_date: "2026-12-10",
      labels: ["docs", " beginner "],
      position: 0,
    });

    expect(task.title).toBe("Add contribution docs");
    expect(task.assignee_id).toBeNull();
    expect(task.due_date).toBe("2026-12-10T00:00:00.000Z");
    expect(task.labels).toEqual(["docs", "beginner"]);
  });

  it("rejects duplicate labels without case sensitivity", () => {
    const result = projectTaskFormSchema.safeParse({
      title: "Improve setup",
      description: "",
      status: "backlog",
      priority: "low",
      assignee_id: "",
      due_date: "",
      labels: ["Setup", "setup"],
      position: 0,
    });

    expect(result.success).toBe(false);
  });

  it("requires non-empty, bounded comments", () => {
    expect(projectTaskCommentFormSchema.safeParse({ body: "   " }).success).toBe(false);
    expect(projectTaskCommentFormSchema.safeParse({ body: "Looks good." }).success).toBe(true);
    expect(projectTaskCommentFormSchema.safeParse({ body: "x".repeat(10001) }).success).toBe(false);
  });
});
