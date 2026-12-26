import { describe, expect, it } from "vitest";
import { checkedRange, datatypeProblem } from "@/lib/ontology/datatypes";

const XSD = "http://www.w3.org/2001/XMLSchema#";

describe("which text fits a datatype", () => {
  it.each([
    ["integer", ["42", "-7", "+0", "007", "123456789012345678901234567890"], ["abc", "4.0", "4 2", "1e3", "٤٢"]],
    ["nonNegativeInteger", ["0", "-0", "9"], ["-1"]],
    ["positiveInteger", ["1"], ["0", "-1"]],
    ["negativeInteger", ["-1"], ["0", "1"]],
    ["nonPositiveInteger", ["0", "-1"], ["1"]],
    ["byte", ["-128", "127"], ["128", "-129"]],
    ["long", ["9223372036854775807"], ["9223372036854775808"]],
    ["unsignedShort", ["65535"], ["65536", "-1"]],
    ["decimal", ["3.5", ".5", "5.", "-1"], ["1e3", ".", "3,5", "INF"]],
    ["double", ["1e3", "-1.5E-7", "INF", "-INF", "NaN", "2"], ["e3", "Infinity", "1e"]],
    ["float", ["1e3"], ["one"]],
    ["boolean", ["true", "false", "1", "0"], ["True", "yes", "2"]],
    ["date", ["2024-02-29", "2026-12-31Z", "2026-12-31+13:30", "-0044-03-15", "12026-01-01"], ["2026-02-29", "2026-13-01", "2026-00-10", "2026-1-1", "31/12/2026", "2026-12-31T00:00:00"]],
    ["dateTime", ["2026-12-31T09:30:00", "2026-12-31T24:00:00", "2026-12-31T09:30:00.5-05:00"], ["2026-12-31", "2026-12-31 09:30:00", "2026-12-31T25:00:00", "2026-04-31T09:30:00"]],
    ["dateTimeStamp", ["2026-12-31T09:30:00Z"], ["2026-12-31T09:30:00"]],
    ["time", ["09:30:00", "24:00:00"], ["9:30", "24:00:01"]],
    ["gYear", ["2026", "-0044"], ["26", "02026"]],
    ["gYearMonth", ["2026-12"], ["2026-13"]],
    ["duration", ["P1Y2M", "PT1.5S", "-P3D", "P1DT2H"], ["P", "PT", "1Y", "P1DT"]],
  ])("%s", (name, fitting, misfits) => {
    for (const text of fitting) expect(datatypeProblem(text, XSD + name), text).toBeNull();
    for (const text of misfits) expect(datatypeProblem(text, XSD + name), text).toContain(`does not fit the datatype ${name}`);
  });

  it("names the spaces when they are all that is wrong", () => {
    expect(datatypeProblem(" 42", `${XSD}integer`)).toBe("This does not fit the datatype integer because of the spaces around it.");
    expect(datatypeProblem("abc", `${XSD}integer`)).toBe("This does not fit the datatype integer. A value that fits looks like 42.");
  });

  it("says nothing about an empty field, plain text, or a datatype it has no rule for", () => {
    for (const datatype of [undefined, `${XSD}string`, `${XSD}constructor`, "https://example.test/integer", "integer"]) {
      expect(datatypeProblem("abc", datatype)).toBeNull();
    }
    expect(datatypeProblem("  ", `${XSD}integer`)).toBeNull();
  });

  it("takes a property's datatype only when it has one range, with a rule", () => {
    expect(checkedRange([`${XSD}integer`])).toBe(`${XSD}integer`);
    for (const ranges of [[], [`${XSD}string`], [`${XSD}integer`, `${XSD}decimal`], ["[ a rdfs:Datatype ]"]]) {
      expect(checkedRange(ranges)).toBeUndefined();
    }
  });
});
