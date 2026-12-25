import { describe, expect, it, vi } from "vitest";
import { isSameOrDescendant } from "@/lib/ontology/superclasses";

const parents: Record<string, string[]> = { leaf: ["left", "right"], left: ["top"], right: ["middle"], middle: ["top"], loopA: ["loopB"], loopB: ["loopA"] };
const parentsOf = () => vi.fn(async (iri: string) => parents[iri] ?? []);

describe("isSameOrDescendant", () => {
  it.each([["leaf", "middle", true], ["leaf", "top", true], ["leaf", "leaf", true], ["left", "middle", false], ["top", "leaf", false], ["loopA", "top", false]])("%s under %s: %s", async (iri, ancestor, expected) => {
    expect(await isSameOrDescendant(iri, ancestor, parentsOf())).toBe(expected);
  });

  it("looks each class up once", async () => {
    const lookUp = parentsOf();
    await isSameOrDescendant("leaf", "absent", lookUp);
    expect(lookUp.mock.calls.map(([iri]) => iri)).toEqual(["leaf", "left", "right", "top", "middle"]);
  });

  it("passes on a failed lookup", async () => {
    await expect(isSameOrDescendant("leaf", "top", async () => { throw new Error("offline"); })).rejects.toThrow("offline");
  });
});
