import { describe, expect, it } from "vitest";
import { mergeForm } from "@/lib/editor/mergeForm";

const t = (value: string, lang = "en") => ({ value, lang });
const blank = t("");
const note = (property_iri: string, ...values: object[]) => ({ property_iri, values: [...values, blank] });
const link = (property_iri: string, ...iris: string[]) => ({ property_iri, property_label: "x", targets: iris.map((iri) => ({ iri, label: iri })) });
const data = (propertyIri: string, value: string) => ({ propertyIri, value, lang: "en" });
const merge = (base: unknown, mine: unknown, theirs: unknown) => mergeForm({ field: base }, { field: mine }, { field: theirs });

describe("mergeForm", () => {
  it.each<[string, unknown, unknown, unknown, unknown]>([
    ["an untouched field", [t("A"), blank], [t("A"), blank], [t("B"), blank], [t("B"), blank]],
    ["a label another person adds", [t("A")], [t("Mine")], [t("A"), t("Un", "fr")], [t("Mine"), t("Un", "fr")]],
    ["a label another person rewrites", [t("A"), t("Un", "fr")], [t("Mine"), t("Un", "fr")], [t("A"), t("Une", "fr")], [t("Mine"), t("Une", "fr")]],
    ["a label another person deletes", [t("A"), t("Un", "fr")], [t("Mine"), t("Un", "fr")], [t("A")], [t("Mine")]],
    ["a comment, above the blank row", [t("A"), blank], [t("Mine"), blank], [t("A"), t("New"), blank], [t("Mine"), t("New"), blank]],
    ["a repeated value once", ["a"], ["a", "b"], ["a", "b", "c"], ["a", "b", "c"]],
    ["added and removed parents", ["a", "b"], ["a", "b", "mine"], ["b", "theirs"], ["b", "mine", "theirs"]],
    ["another annotation", [note("p", t("A")), note("q", t("Q"))], [note("p", t("Mine")), note("q", t("Q"))],
      [note("p", t("A")), note("q", t("Q2")), note("r", t("R"))],
      [note("p", t("Mine")), note("q", t("Q2")), { property_iri: "r", values: [t("R")] }]],
    ["a relationship target", [link("p", "a")], [link("p", "a", "mine")], [link("p", "a", "theirs")], [link("p", "a", "mine", "theirs")]],
    ["a rewritten comment when the one the author edited is gone", [t("A"), t("B")], [t("Mine"), t("B")], [t("B2")], [t("Mine"), t("B2")]],
    ["the edit of one comment and not the author's other one", [t("A"), t("B")], [t("A"), t("Mine")], [t("A2"), t("B2")], [t("A2"), t("Mine")]],
    ["an edit beside a change both made", [t("A"), t("B")], [t("A"), t("Both")], [t("A2"), t("Both")], [t("A2"), t("Both")]],
    ["a value of another property", [data("p", "A")], [data("p", "Mine")], [data("q", "New")], [data("p", "Mine"), data("q", "New")]],
    ["labels looked up for parents", { a: "A" }, { a: "A", m: "M" }, { a: "A", o: "O" }, { a: "A", o: "O", m: "M" }],
  ])("takes in %s", (_, base, mine, theirs, expected) => {
    expect(merge(base, mine, theirs)).toEqual({ field: expected });
  });

  it.each<[string, unknown, unknown, unknown]>([
    ["both rewrote the same text", [t("A")], [t("Mine")], [t("Theirs")]],
    ["the author deleted what the other rewrote", [t("A"), t("B", "fr")], [t("A")], [t("A"), t("C", "fr")]],
    ["both made the same change", ["a"], ["a", "b"], ["a", "b"]],
    ["both set a single value", null, "mine", "theirs"],
    ["the author deleted a whole annotation", [note("p", t("A"))], [], [note("p", t("A"))]],
    ["only display labels differ", [link("p", "a")], [link("p", "a")], [{ ...link("p", "a"), property_label: "Other" }]],
  ])("leaves the author's field alone when %s", (_, base, mine, theirs) => {
    expect(merge(base, mine, theirs)).toEqual({});
  });
});
