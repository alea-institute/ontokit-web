import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { mockFetch, mockOk, resetFetch } from "@/__tests__/helpers/mockFetch";
import { changesApi, type EntityChange, type OriginChangeEvent } from "@/lib/api/changes";

describe("changesApi", () => {
  beforeEach(resetFetch);

  const malformedCursors = [
    { kind: "an array", cursor: ["next"] },
    { kind: "an object", cursor: { length: 1 } },
  ];

  it("serializes the feed window, repeated filters and an opaque cursor", async () => {
    mockOk({ items: [], next_cursor: null });

    await changesApi.list("project-1", undefined, {
      days: 30,
      branch: "review/working",
      origin: ["ai", "ai_edited"],
      author: ["user-1", "user-2"],
      entity_type: ["class", "individual", "property"],
      event_type: ["create", "update"],
      limit: 25,
      cursor: "next+/=",
    });

    const [input, init] = mockFetch.mock.calls[0];
    const { pathname, searchParams } = new URL(input);
    expect(pathname).toBe("/api/v1/projects/project-1/analytics/changes");
    expect([...searchParams]).toEqual([
      ["days", "30"], ["branch", "review/working"],
      ["origin", "ai"], ["origin", "ai_edited"],
      ["author", "user-1"], ["author", "user-2"],
      ["entity_type", "class"], ["entity_type", "individual"], ["entity_type", "property"],
      ["event_type", "create"], ["event_type", "update"],
      ["limit", "25"], ["cursor", "next+/="],
    ]);
    expect(new Headers(init.headers).has("Authorization")).toBe(false);
  });

  it.each(malformedCursors)("normalizes $kind from the feed to a null cursor", async ({ cursor }) => {
    mockOk({ items: [], next_cursor: cursor });

    expect((await changesApi.list("project-1")).next_cursor).toBeNull();
  });

  it.each(malformedCursors)("omits $kind from the outgoing cursor parameter", async ({ cursor }) => {
    mockOk({ items: [], next_cursor: null });

    // Simulate an untyped caller passing malformed runtime data.
    await changesApi.list("project-1", undefined, { cursor: cursor as unknown as string });

    expect(new URL(mockFetch.mock.calls[0][0]).searchParams.has("cursor")).toBe(false);
  });

  it("round-trips an opaque cursor into the next request", async () => {
    const cursor = "next+/=";
    mockOk({ items: [], next_cursor: cursor });
    mockOk({ items: [], next_cursor: null });

    const page = await changesApi.list("project-1");
    expect(page.next_cursor).toBe(cursor);
    await changesApi.list("project-1", undefined, { cursor: page.next_cursor ?? undefined });

    expect(new URL(mockFetch.mock.calls[1][0]).searchParams.getAll("cursor")).toEqual([cursor]);
  });

  it.each([4096, 4097])("enforces the feed cursor limit for a %i-character response", async (length) => {
    const cursor = "c".repeat(length);
    mockOk({ items: [], next_cursor: cursor });

    expect((await changesApi.list("project-1")).next_cursor).toBe(length === 4096 ? cursor : null);
  });

  it("types nullable event metadata and the actor ID that redacted readers receive as null", () => {
    expectTypeOf<OriginChangeEvent["user_id"]>().toEqualTypeOf<string | null>();
    expectTypeOf<OriginChangeEvent["user_name"]>().toEqualTypeOf<string | null>();
    expectTypeOf<EntityChange["authors"][number]["user_id"]>().toEqualTypeOf<string | null>();
    expectTypeOf<OriginChangeEvent["commit_hash"]>().toEqualTypeOf<string | null>();
    expectTypeOf<OriginChangeEvent["old_values"]>().toEqualTypeOf<Record<string, unknown> | null>();
    expectTypeOf<OriginChangeEvent["new_values"]>().toEqualTypeOf<Record<string, unknown> | null>();
  });

  it("reads the lighter marker feed with the selected window and origins", async () => {
    const response = { items: [], truncated: true };
    mockOk(response);

    expect(await changesApi.listChangedEntities("project-1", undefined, {
      days: 90,
      origin: ["ai", "system"],
    })).toEqual(response);

    const [input] = mockFetch.mock.calls[0];
    const { pathname, searchParams } = new URL(input);
    expect(pathname).toBe("/api/v1/projects/project-1/analytics/changed-entities");
    expect([...searchParams]).toEqual([["days", "90"], ["origin", "ai"], ["origin", "system"]]);
  });

  it("sends only query parameters supported by each endpoint", async () => {
    const filters = { days: 7, author: ["user-1"], net_change: ["transient"] };
    mockOk({ items: [], next_cursor: null });
    await changesApi.list("project-1", undefined, filters);
    mockOk({ items: [], truncated: false });
    await changesApi.listChangedEntities("project-1", undefined, filters);

    const urls = mockFetch.mock.calls.map(([input]) => new URL(input).searchParams);
    expect([...urls[0]]).toEqual([["days", "7"], ["author", "user-1"]]);
    expect([...urls[1]]).toEqual([["days", "7"]]);
  });

  it("keeps every filter within the feed's limits before sending", async () => {
    mockOk({ items: [], next_cursor: null });
    const authors = Array.from({ length: 60 }, (_, index) => `user-${index}`);

    await changesApi.list("project-1", undefined, {
      origin: ["ai", "ai", "human", "system", "ai_edited"],
      author: ["x".repeat(256), "user-0", ...authors],
      cursor: "c".repeat(4097),
    });

    const { searchParams } = new URL(mockFetch.mock.calls[0][0]);
    expect(searchParams.getAll("origin")).toEqual(["ai", "human", "system", "ai_edited"]);
    expect(searchParams.getAll("author")).toEqual(authors.slice(0, 50));
    expect(searchParams.has("cursor")).toBe(false);
  });
});
