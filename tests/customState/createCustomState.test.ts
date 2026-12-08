/**
 * Tests of THE INTERFACE (CustomState from pages/customState/interface.ts) as implemented once in
 * pages/customState/createCustomState.ts, executed against the in-memory driver - no firebase needed.
 *
 * The same expectations have to hold for every driver, so to test a new driver against the contract
 * it is enough to swap createMemoryDriver() in make() below.
 *
 *   /bin/bash test.sh tests/customState
 */
import { describe, it, expect } from "vitest";

import createCustomState from "../../pages/customState/createCustomState.ts";

import createMemoryDriver, { compareKeys } from "../../pages/customState/memoryDriver.ts";

const ROOT = "users/john,doe@gmail,com/my_section";

function make(sectionContent?: any) {
  const driver = createMemoryDriver(
    sectionContent === undefined ? {} : { users: { "john,doe@gmail,com": { my_section: sectionContent } } }
  );

  return { driver, state: createCustomState({ driver, root: ROOT }) };
}

const todos = {
  todos: {
    a: { text: "Buy bread", done: false },
    b: { text: "Call dentist", done: true },
    c: { text: "Bake BREAD", done: false },
    d: { text: "Sleep", done: false },
    e: { text: "Run", done: true },
  },
};

describe("createCustomState", () => {
  describe("get / set / del", () => {
    it("writes under the root and reads it back, string and array keys", async () => {
      const { driver, state } = make();

      await state.set({ key: "todos/a", data: { text: "x" } });

      expect(await state.get("todos/a")).toEqual({ text: "x" });
      expect(await state.get(["todos", "a"])).toEqual({ text: "x" });
      expect(await state.get()).toEqual({ todos: { a: { text: "x" } } });
      expect(driver.dump()).toEqual({
        users: { "john,doe@gmail,com": { my_section: { todos: { a: { text: "x" } } } } },
      });
    });

    it("get of nothing is null", async () => {
      const { state } = make();

      expect(await state.get("nope/nope")).toBe(null);
    });

    it("del removes the subtree", async () => {
      const { state } = make(todos);

      await state.del("todos/a");

      expect(await state.get("todos/a")).toBe(null);
      expect(await state.count("todos")).toBe(4);
    });
  });

  describe("push", () => {
    it("returns only the generated key, relative to the pushed key", async () => {
      const { state } = make();

      const id = await state.push({ key: "todos", data: { text: "x" } });

      expect(id).not.toContain("/");
      expect(await state.get(["todos", id])).toEqual({ text: "x" });
    });

    it("generated keys sort by time of creation", async () => {
      const { state } = make();

      const first = await state.push({ key: "todos", data: 1 });
      const second = await state.push({ key: "todos", data: 2 });

      const { items } = await state.list("todos");

      expect(items.map((item) => item.key)).toEqual([first, second]);
    });
  });

  describe("fetchMultiple", () => {
    it("values in the order of keys, null where nothing is there", async () => {
      const { state } = make(todos);

      expect(await state.fetchMultiple(["todos/b/text", "todos/nope", ["todos", "a", "done"]])).toEqual([
        "Call dentist",
        null,
        false,
      ]);
    });

    it("rejects when keys is not an array", async () => {
      const { state } = make(todos);

      await expect(state.fetchMultiple("todos/a" as any)).rejects.toThrow("keys is not an array");
    });
  });

  describe("search", () => {
    it("searchByKey returns paths relative to the section", async () => {
      const { state } = make(todos);

      expect(await state.searchByKey("todos", "tex%")).toHaveLength(5);
      expect(await state.searchByKey(undefined, "todos")).toEqual(["todos"]);
    });

    it("searchByValue is case insensitive by default", async () => {
      const { state } = make(todos);

      expect(await state.searchByValue("todos", "%bread%")).toEqual(["todos/a/text", "todos/c/text"]);
      expect(await state.searchByValue("todos", "%bread%", { caseSensitive: true })).toEqual(["todos/a/text"]);
    });

    it("searchObjects returns path of the object owning the field", async () => {
      const { state } = make(todos);

      expect(await state.searchObjects("todos", "text", "%bread%")).toEqual(["todos/a", "todos/c"]);
      expect(await state.searchObjects("todos", "done", "true")).toEqual(["todos/b", "todos/e"]);
    });
  });

  describe("count", () => {
    it("direct children, 0 for primitive and for nothing", async () => {
      const { state } = make(todos);

      expect(await state.count("todos")).toBe(5);
      expect(await state.count("todos/a")).toBe(2);
      expect(await state.count("todos/a/text")).toBe(0);
      expect(await state.count("nope")).toBe(0);
      expect(await state.count()).toBe(1);
    });
  });

  describe("list", () => {
    const keys = (page: { items: { key: string }[] }) => page.items.map((item) => item.key);

    it("without limit returns all children, no cursors", async () => {
      const { state } = make(todos);

      const page = await state.list("todos");

      expect(keys(page)).toEqual(["a", "b", "c", "d", "e"]);
      expect(page.items[0].value).toEqual({ text: "Buy bread", done: false });
      expect(page.next).toBe(undefined);
      expect(page.prev).toBe(undefined);
    });

    it("walks forward and back with cursors", async () => {
      const { state } = make(todos);

      const first = await state.list("todos", { limit: 2 });

      expect(keys(first)).toEqual(["a", "b"]);
      expect(first.prev).toBe(undefined);
      expect(first.next).toBe("b");

      const second = await state.list("todos", { limit: 2, after: first.next });

      expect(keys(second)).toEqual(["c", "d"]);
      expect(second.prev).toBe("c");
      expect(second.next).toBe("d");

      const third = await state.list("todos", { limit: 2, after: second.next });

      expect(keys(third)).toEqual(["e"]);
      expect(third.next).toBe(undefined);
      expect(third.prev).toBe("e");

      const back = await state.list("todos", { limit: 2, before: third.prev });

      expect(keys(back)).toEqual(["c", "d"]);
      expect(back.next).toBe("d");
      expect(back.prev).toBe("c");

      const backToFirst = await state.list("todos", { limit: 2, before: back.prev });

      expect(keys(backToFirst)).toEqual(["a", "b"]);
      expect(backToFirst.prev).toBe(undefined);
      expect(backToFirst.next).toBe("b");
    });

    it("reverse: the same cursors, opposite order", async () => {
      const { state } = make(todos);

      const first = await state.list("todos", { limit: 2, reverse: true });

      expect(keys(first)).toEqual(["e", "d"]);
      expect(first.prev).toBe(undefined);

      const second = await state.list("todos", { limit: 2, reverse: true, after: first.next });

      expect(keys(second)).toEqual(["c", "b"]);

      const back = await state.list("todos", { limit: 2, reverse: true, before: second.prev });

      expect(keys(back)).toEqual(["e", "d"]);
      expect(back.prev).toBe(undefined);

      expect(keys(await state.list("todos", { limit: 1, reverse: true }))).toEqual(["e"]);
    });

    it("integer looking keys first (numerically), then the rest as text", async () => {
      const { state } = make({ urls: { 10: "j", 2: "b", b: "x", 1: "a", a: "y", "01": "z" } });

      expect(keys(await state.list("urls"))).toEqual(["1", "2", "10", "01", "a", "b"]);
      expect(keys(await state.list("urls", { limit: 1, reverse: true }))).toEqual(["b"]);
    });

    it("nothing or primitive under the key: no items", async () => {
      const { state } = make(todos);

      expect(await state.list("nope")).toEqual({ items: [], next: undefined, prev: undefined });
      expect(keys(await state.list("todos/a/text"))).toEqual([]);
    });

    it("cursor behind the last child: no items, no cursors", async () => {
      const { state } = make(todos);

      expect(await state.list("todos", { limit: 2, after: "zzz" })).toEqual({
        items: [],
        next: undefined,
        prev: undefined,
      });
    });

    it("rejects wrong options before touching the storage", async () => {
      const { state } = make(todos);

      await expect(state.list("todos", { after: "a", before: "b" })).rejects.toThrow("can't be used together");
      await expect(state.list("todos", { limit: 0 })).rejects.toThrow("positive integer");
      await expect(state.list("todos", { limit: 1.5 })).rejects.toThrow("positive integer");
    });
  });

  describe("root", () => {
    it("function is called on every operation and its error rejects the operation", async () => {
      let user: string | undefined;

      const state = createCustomState({
        driver: createMemoryDriver(),
        root: () => {
          if (user) {
            return `users/${user}/my_section`;
          }

          throw new Error("not ready");
        },
      });

      await expect(state.get("a")).rejects.toThrow("not ready");

      user = "john";

      await state.set({ key: "a", data: 1 });

      expect(await state.get("a")).toBe(1);
    });

    it("empty root rejects", async () => {
      const state = createCustomState({ driver: createMemoryDriver(), root: " " });

      await expect(state.get("a")).rejects.toThrow("root is not specified");
    });
  });
});

describe("compareKeys", () => {
  it("orders like the contract requires", () => {
    expect(["b", "10", "a", "2", "-1", "01"].sort(compareKeys)).toEqual(["-1", "2", "10", "01", "a", "b"]);
  });
});
