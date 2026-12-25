import { describe, expect, it } from "vitest";

import { NAV } from "@/components/Sidebar";

import { SECTION_PATHS, sectionForPath } from "./nav-routes";

describe("nav-routes (#1308)", () => {
  it("has exactly one route per sidebar item", () => {
    expect(Object.keys(SECTION_PATHS).sort()).toEqual(NAV.map((n) => n.id).sort());
  });

  it("never maps two sections to the same path", () => {
    const paths = Object.values(SECTION_PATHS);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it.each(Object.entries(SECTION_PATHS))("resolves %s from %s", (section, path) => {
    expect(sectionForPath(path)).toBe(section);
  });

  it("maps /staking to staking, not wallet or payments", () => {
    expect(sectionForPath("/staking")).toBe("staking");
  });

  it("ignores trailing slashes and letter case", () => {
    expect(sectionForPath("/staking/")).toBe("staking");
    expect(sectionForPath("/Farming")).toBe("farming");
    expect(sectionForPath("//")).toBe("wallet");
  });

  it("falls back to wallet for an unknown path", () => {
    expect(sectionForPath("/nope")).toBe("wallet");
    expect(sectionForPath("/staking/unknown")).toBe("wallet");
  });
});
