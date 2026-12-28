import { afterEach, describe, expect, it, vi } from "vitest";

// ServiceTitan is never called: the client is replaced
const campaignsAnswer = vi.hoisted(() => ({ resolve: null as null | ((rows: unknown[]) => void) }));
vi.mock("./client", () => ({
  stGet: vi.fn(async () => ({ data: [], hasMore: false, continueFrom: null })),
  stGetAll: vi.fn(
    (path: string) =>
      path.includes("campaigns")
        ? new Promise((r) => (campaignsAnswer.resolve = r)) // a slow campaigns list
        : Promise.resolve([]),
  ),
}));

import { syncBusiness } from "./business";

afterEach(() => vi.useRealTimers());

describe("syncBusiness", () => {
  it("does not wait for a slow campaigns list, and uses it once it arrives", async () => {
    vi.useFakeTimers();
    const first = syncBusiness(Date.now() - 864e5);
    await vi.advanceTimersByTimeAsync(9_000);
    const r1 = await first;
    expect(r1.campaignsPending).toBe(true);
    expect(r1.campaigns).toEqual([]);

    campaignsAnswer.resolve!([{ id: 7, name: " Google Ads ", category: { name: "Online" }, campaignPhoneNumbers: [] }]);
    const r2 = await syncBusiness(Date.now() - 864e5);
    expect(r2.campaignsPending).toBe(false);
    expect(r2.campaigns).toEqual([{ id: 7, name: "Google Ads", category: "Online", numbers: [] }]);
  });
});
