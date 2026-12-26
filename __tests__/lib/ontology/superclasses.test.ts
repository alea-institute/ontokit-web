import { describe, expect, it, vi } from "vitest";
import { findBelow, isSameOrDescendant, shareLookups } from "@/lib/ontology/superclasses";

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

describe("finding the classes that cannot be a parent", () => {
  // Forty classes share the same five levels above them.
  const place = (iri: string) => ({ parent_iris: iri.startsWith("c") ? ["p5"] : iri === "p0" ? [] : [`p${Number(iri.slice(1)) - 1}`], child_count: 1 });
  const candidates = Array.from({ length: 40 }, (_, i) => `c${i}`);

  it("asks about each class once, a few at a time, and not again for the next search", async () => {
    let running = 0;
    let most = 0;
    const ask = vi.fn(async (iri: string) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 0));
      running--;
      return place(iri);
    });
    const { lookUp } = shareLookups(ask);
    expect((await findBelow("x9", candidates, lookUp)).below.size).toBe(0);
    expect(most).toBe(6);
    expect(ask).toHaveBeenCalledTimes(1 + 40 + 6);
    await findBelow("x9", candidates.slice(0, 20), lookUp);
    expect(ask).toHaveBeenCalledTimes(47);
  });

  it("marks only the class whose lookup failed, and asks about it again", async () => {
    let failing = true;
    const ask = vi.fn(async (iri: string) => { if (failing && iri === "c1") throw new Error("busy"); return place(iri); });
    const { lookUp } = shareLookups(ask);
    expect(await findBelow("p5", ["c1", "p2"], lookUp)).toEqual({ below: new Set(), unknown: new Set(["c1"]) });
    failing = false;
    expect(await findBelow("p5", ["c1", "p2"], lookUp)).toEqual({ below: new Set(["c1"]), unknown: new Set() });
    expect(ask.mock.calls.filter(([iri]) => iri === "c1")).toHaveLength(2);
  });

  it("still settles each candidate when the class itself has no answer", async () => {
    const { lookUp } = shareLookups(async (iri) => { if (iri === "p5") throw new Error("busy"); return place(iri); });
    expect(await findBelow("p5", ["c1", "p2"], lookUp)).toEqual({ below: new Set(["c1"]), unknown: new Set() });
  });

  // p0 has p1, p1 has p2, and so on down to p5, which has forty.
  const childrenOf = (iri: string) => iri === "p5" ? candidates.map((c) => ({ iri: c, child_count: 0 })) : [{ iri: `p${Number(iri.slice(1)) + 1}`, child_count: iri === "p4" ? 40 : 1 }];

  it("looks down from a class with few branches below it, and up from none of the results", async () => {
    const lookUp = vi.fn(async (iri: string) => place(iri));
    const listed = vi.fn(async (iri: string) => childrenOf(iri));
    expect(await findBelow("p3", [...candidates, "p1", "p3"], lookUp, listed)).toEqual({ below: new Set([...candidates, "p3"]), unknown: new Set() });
    expect(lookUp).toHaveBeenCalledTimes(1);
    expect(listed.mock.calls.map(([iri]) => iri)).toEqual(["p3", "p4", "p5"]);
  });

  it.each([
    ["a list is shorter than its count", async (iri: string) => (iri === "p4" ? [] : childrenOf(iri))],
    ["a list fails", async () => { throw new Error("busy"); }],
    ["there are too many branches", async (iri: string) => Array.from({ length: iri === "p3" ? 1 : 7 }, (_, i) => ({ iri: `${iri}-${i}`, child_count: 7 }))],
  ])("looks up from the results when %s", async (_, listed) => {
    expect(await findBelow("p3", ["c1", "p2"], async (iri) => place(iri), listed)).toEqual({ below: new Set(["c1"]), unknown: new Set() });
  });

  it("sends nothing more once the waiting requests are dropped", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const ask = vi.fn(async (iri: string) => { await gate; return place(iri); });
    const { lookUp, dropWaiting } = shareLookups(ask, 2);
    const answers = Promise.allSettled(["c1", "c2", "c3"].map(lookUp));
    dropWaiting();
    release();
    expect((await answers).map(({ status }) => status)).toEqual(["fulfilled", "fulfilled", "rejected"]);
    expect(ask).toHaveBeenCalledTimes(2);
    await lookUp("c3");
    expect(ask).toHaveBeenCalledTimes(3);
  });
});
