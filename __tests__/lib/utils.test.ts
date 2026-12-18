import { describe, expect, it } from "vitest";
import {
  calendarDaysAgo,
  getLocalName,
  getNamespace,
  getPreferredLabel,
  formatDate,
  formatDateTime,
  formatTimeAgo,
  debounce,
  generateId,
} from "@/lib/utils";

describe("getLocalName", () => {
  it("extracts name after hash", () => {
    expect(getLocalName("http://example.org/ontology#Person")).toBe("Person");
  });

  it("extracts name after last slash", () => {
    expect(getLocalName("http://example.org/ontology/Person")).toBe("Person");
  });

  it("returns full string when no delimiter", () => {
    expect(getLocalName("Person")).toBe("Person");
  });

  it("handles hash with empty local name", () => {
    expect(getLocalName("http://example.org/ontology#")).toBe("");
  });

  it("prefers hash over slash", () => {
    expect(getLocalName("http://example.org/ontology#ns/Person")).toBe("ns/Person");
  });
});

describe("getNamespace", () => {
  it("extracts namespace with hash", () => {
    expect(getNamespace("http://example.org/ontology#Person")).toBe(
      "http://example.org/ontology#"
    );
  });

  it("extracts namespace with slash", () => {
    expect(getNamespace("http://example.org/ontology/Person")).toBe(
      "http://example.org/ontology/"
    );
  });

  it("returns empty for no delimiter", () => {
    expect(getNamespace("Person")).toBe("");
  });
});

describe("getPreferredLabel", () => {
  it("returns preferred language label", () => {
    const labels = [
      { value: "Persona", lang: "it" },
      { value: "Person", lang: "en" },
    ];
    expect(getPreferredLabel(labels, "en")).toBe("Person");
  });

  it("falls back to first label", () => {
    const labels = [
      { value: "Persona", lang: "it" },
      { value: "Personne", lang: "fr" },
    ];
    expect(getPreferredLabel(labels, "en")).toBe("Persona");
  });

  it("returns empty string for empty array", () => {
    expect(getPreferredLabel([])).toBe("");
  });

  it("uses en as default language", () => {
    const labels = [
      { value: "Persona", lang: "it" },
      { value: "Person", lang: "en" },
    ];
    expect(getPreferredLabel(labels)).toBe("Person");
  });
});

describe("formatDate", () => {
  it("formats a date string", () => {
    const result = formatDate("2024-01-15T10:30:00Z");
    expect(result).toContain("2024");
    expect(result).toContain("15");
  });
});

describe("formatDateTime", () => {
  it("formats a date string with time", () => {
    const result = formatDateTime("2024-01-15T10:30:00Z");
    expect(result).toContain("2024");
  });
});

describe("formatTimeAgo", () => {
  const now = new Date("2026-08-20T12:00:00Z");

  it.each([
    ["2026-08-20T11:59:30Z", "just now"],
    ["2026-08-20T11:55:00Z", "5m ago"],
    ["2026-08-20T09:00:00Z", "3h ago"],
    ["2026-08-18T12:00:00Z", "2d ago"],
  ])("formats %s as %s", (date, expected) => {
    expect(formatTimeAgo(date, now)).toBe(expected);
  });

  it("accepts Date inputs and falls back to a locale date after seven days", () => {
    const oldDate = new Date("2026-08-01T12:00:00Z");
    expect(formatTimeAgo(oldDate, now)).toBe(oldDate.toLocaleDateString());
  });
});

describe("calendarDaysAgo", () => {
  const now = new Date(2026, 3, 8, 8, 0);

  it.each([
    [new Date(2026, 3, 8, 0, 5), 0],
    [new Date(2026, 3, 7, 23, 0), 1],
    [new Date(2026, 3, 7, 0, 1), 1],
    [new Date(2026, 3, 6, 23, 59), 2],
    [new Date(2026, 3, 9, 1, 0), -1],
  ])("counts %s as %i calendar days before 8:00 on 8 April", (date, expected) => {
    expect(calendarDaysAgo(date, now)).toBe(expected);
  });
});

describe("generateId", () => {
  it("returns a string", () => {
    const id = generateId();
    expect(typeof id).toBe("string");
    expect(id.length).toBeGreaterThan(0);
  });

  it("returns unique values", () => {
    const id1 = generateId();
    const id2 = generateId();
    expect(id1).not.toBe(id2);
  });
});

describe("debounce", () => {
  it("delays function execution", async () => {
    let callCount = 0;
    const fn = debounce(() => {
      callCount++;
    }, 50);

    fn();
    fn();
    fn();

    expect(callCount).toBe(0);

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(callCount).toBe(1);
  });
});
