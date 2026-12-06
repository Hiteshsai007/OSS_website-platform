import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), channel: vi.fn(), on: vi.fn(), subscribe: vi.fn(), removeChannel: vi.fn(), callback: null as (() => void) | null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowserClient: () => ({ channel: mocks.channel, removeChannel: mocks.removeChannel }) }));
import { RecruitmentRefresh } from "./recruitment-refresh";

describe("private recruitment realtime updates", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  it("subscribes only to the current user's signal and removes the channel on unmount", () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const channel = { on: mocks.on, subscribe: mocks.subscribe };
    mocks.channel.mockReturnValue(channel);
    mocks.on.mockImplementation((_event, _filter, cb) => { mocks.callback = cb; return channel; });
    mocks.subscribe.mockReturnValue(channel);
    mocks.refresh.mockClear(); mocks.removeChannel.mockClear();
    const { unmount } = render(<RecruitmentRefresh userId="user-123" />);
    expect(mocks.on).toHaveBeenCalledWith("postgres_changes", expect.objectContaining({ table: "recruitment_progress_signals", filter: "user_id=eq.user-123" }), expect.any(Function));
    act(() => mocks.callback?.());
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    unmount();
    expect(mocks.removeChannel).toHaveBeenCalledWith(channel);
  });
});
