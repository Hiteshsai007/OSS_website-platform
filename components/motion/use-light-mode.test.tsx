import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useLightMode } from "./use-light-mode";

afterEach(() => document.documentElement.classList.remove("light"));

describe("GridScan theme", () => {
  it("follows live light-to-dark theme changes instead of retaining shader colors", async () => {
    const { result } = renderHook(() => useLightMode());
    expect(result.current).toBe(false);
    act(() => document.documentElement.classList.add("light"));
    await waitFor(() => expect(result.current).toBe(true));
    act(() => document.documentElement.classList.remove("light"));
    await waitFor(() => expect(result.current).toBe(false));
  });
});
