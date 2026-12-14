import { describe, expect, it } from "vitest";
import { performanceLevel } from "./performance";

describe("agent performance colors", () => {
  it("goes from green (1) to red (5) by booking rate on lead calls", () => {
    expect(performanceLevel(9, 10)).toBe(1); // 90%
    expect(performanceLevel(85, 100)).toBe(1); // 85% exactly
    expect(performanceLevel(8, 10)).toBe(2); // 80%
    expect(performanceLevel(7, 10)).toBe(3); // 70%
    expect(performanceLevel(6, 10)).toBe(4); // 60%
    expect(performanceLevel(3, 10)).toBe(5); // 30%
    expect(performanceLevel(0, 10)).toBe(5);
  });

  it("too few lead calls to judge: no color", () => {
    expect(performanceLevel(4, 4)).toBeNull();
    expect(performanceLevel(0, 0)).toBeNull();
  });
});
