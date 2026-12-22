import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compose } from "@/composition.js";
import { cli, useWorkspace, write } from "@tests/e2e/helpers.js";

const workspace = useWorkspace();
const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
const silent = { out: (): void => {}, err: (): void => {} };
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const BAD_KEYS = ["/a", "a/", "a//b", "a b", "a~b", ".", "..", "a/../b", "a/.", "x\ny"];

describe("UC-TS-STORE-01 store commands on the default FileStore (e2e)", () => {
  it("put, get, list (sorted, by prefix) and delete under data/store", async () => {
    expect(await cli(["store", "put", "b", "2"])).toEqual({ code: 0, out: ["stored b"], err: [] });
    expect((await cli(["store", "put", "a/x/y", "1"])).out).toEqual(["stored a/x/y"]);
    expect((await cli(["store", "put", "a/x/y", "3"])).code).toBe(0);
    expect((await cli(["store", "put", ".h", "h"])).code).toBe(0);
    expect(readFileSync(join(workspace(), "data/store/a/x/y"), "utf8")).toBe("3");
    expect(readdirSync(join(workspace(), "data/store/a/x"))).toEqual(["y"]);
    expect((await cli(["store", "get", "a/x/y"])).out).toEqual(["3"]);
    expect((await cli(["store", "list"])).out).toEqual([".h", "a/x/y", "b"]);
    expect((await cli(["store", "list", "a/"])).out).toEqual(["a/x/y"]);
    expect(await cli(["store", "delete", "b"])).toEqual({ code: 0, out: ["deleted b"], err: [] });
    expect(existsSync(join(workspace(), "data/store/b"))).toBe(false);
    expect((await cli(["store", "list"], { STORE_BACKEND: "file" })).out).toEqual([".h", "a/x/y"]);
  });

  it("STORE_ROOT and STORE_BACKEND=memory are honoured", async () => {
    mkdirSync(join(workspace(), "elsewhere"));
    expect((await cli(["store", "put", "k", "v"], { STORE_ROOT: "elsewhere" })).code).toBe(0);
    expect(readFileSync(join(workspace(), "elsewhere/k"), "utf8")).toBe("v");
    expect((await cli(["store", "put", "m", "v"], { STORE_BACKEND: "memory" })).out).toEqual(["stored m"]);
    expect((await cli(["store", "list"])).out).toEqual([]);
    expect((await cli(["store", "list"], { STORE_BACKEND: "memory" })).out).toEqual([]);
  });
});

describe("UC-TS-STORE-01 memory backends keep data for the life of the composed services (e2e)", () => {
  it("MemoryStore round-trips, lists sorted by prefix and deletes", () => {
    const store = compose({ STORE_BACKEND: "memory" }, silent, workspace()).store;
    store.put("b", bytes("2"));
    store.put("a/x", bytes("1"));
    expect(store.get("a/x")).toEqual(bytes("1"));
    expect(store.list("")).toEqual(["a/x", "b"]);
    expect(store.list("a")).toEqual(["a/x"]);
    expect(store.delete("a/x")).toBe(true);
    expect(store.get("a/x")).toBeUndefined();
  });

  it("MemoryObjectStore returns body, content type and etag", () => {
    const services = compose({ OBJECT_BACKEND: "memory" }, silent, workspace());
    const etag = services.objects.putObject("bucket", "k", bytes("body"), "text/csv");
    expect(etag).toBe(sha("body"));
    expect(services.objects.getObject("bucket", "k")).toEqual({ body: bytes("body"), contentType: "text/csv", etag });
    expect(() => services.objects.getObject("bucket2", "k")).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.object_missing", vars: { bucket: "bucket2", key: "k" } }),
    );
  });
});

describe("UC-TS-STORE-N1 store commands (e2e)", () => {
  it("invalid keys → 2 on every action, before the root is checked", async () => {
    for (const key of BAD_KEYS) {
      expect(await cli(["store", "get", key], { STORE_ROOT: "missing" })).toEqual({
        code: 2,
        out: [],
        err: [`error: invalid key ${key}`],
      });
      expect((await cli(["store", "put", key, "v"], { STORE_BACKEND: "memory" })).code).toBe(2);
      expect((await cli(["store", "delete", key], { STORE_BACKEND: "memory" })).code).toBe(2);
      expect((await cli(["store", "get", key], { STORE_BACKEND: "memory" })).code).toBe(2);
    }
  });

  it("missing key, directory and missing root → 3; foreign files are not listed", async () => {
    await cli(["store", "put", "d/k", "v"]);
    write("data/store/stray~tmp", "x");
    for (const argv of [["store", "get", "d"], ["store", "delete", "d"], ["store", "get", "none"], ["store", "delete", "none"]]) {
      expect(await cli(argv)).toEqual({ code: 3, out: [], err: [`error: missing key ${argv[2]}`] });
    }
    expect((await cli(["store", "delete", "none"], { STORE_BACKEND: "memory" })).code).toBe(3);
    expect((await cli(["store", "list"])).out).toEqual(["d/k"]);
    for (const argv of [["store", "get", "k"], ["store", "put", "k", "v"], ["store", "delete", "k"], ["store", "list"]]) {
      expect(await cli(argv, { STORE_ROOT: "missing" })).toEqual({ code: 3, out: [], err: [`error: store root missing: ${join(workspace(), "missing")}`] });
    }
  });

  it("bad arity, unknown action and unknown backend → 2", async () => {
    for (const argv of [
      ["store"],
      ["store", "put", "k"],
      ["store", "put", "k", "v", "x"],
      ["store", "get"],
      ["store", "get", "a", "b"],
      ["store", "delete"],
      ["store", "delete", "a", "b"],
      ["store", "list", "a", "b"],
      ["store", "x", "k"],
    ]) {
      expect(await cli(argv)).toEqual({ code: 2, out: [], err: [expect.stringMatching(/^error: usage: typescript-template /)] });
    }
    for (const value of ["x", "toString"]) {
      expect(await cli(["store", "list"], { STORE_BACKEND: value })).toEqual({
        code: 2,
        out: [],
        err: [`error: invalid configuration STORE_BACKEND=${value}`],
      });
    }
  });

  it("an unexpected file-system error propagates", async () => {
    write("plain-file", "x");
    await expect(cli(["store", "put", "k", "v"], { STORE_ROOT: "plain-file" })).rejects.toThrow();
  });
});

describe("UC-TS-OBJ-01 object commands on the default FileObjectStore (e2e)", () => {
  it("put writes body and sidecar; get prints content type, etag and body", async () => {
    expect(await cli(["object", "put", "bucket-1", "a/b.json", "{}", "application/json"])).toEqual({
      code: 0,
      out: [sha("{}")],
      err: [],
    });
    const dir = join(workspace(), "data/objects/bucket-1/a");
    expect(readdirSync(dir).sort()).toEqual(["b.json", "b.json.meta.json"]);
    expect(JSON.parse(readFileSync(join(dir, "b.json.meta.json"), "utf8"))).toEqual({ contentType: "application/json" });
    expect((await cli(["object", "get", "bucket-1", "a/b.json"])).out).toEqual([`application/json ${sha("{}")}`, "{}"]);
    expect((await cli(["object", "put", "bucket-1", "a/b.json", "x"])).out).toEqual([sha("x")]);
    expect((await cli(["object", "get", "bucket-1", "a/b.json"])).out).toEqual([`text/plain ${sha("x")}`, "x"]);
  });

  it("OBJECT_ROOT and OBJECT_BACKEND=memory are honoured", async () => {
    mkdirSync(join(workspace(), "objs"));
    expect((await cli(["object", "put", "bucket", "k", "v"], { OBJECT_ROOT: "objs", OBJECT_BACKEND: "file" })).code).toBe(0);
    expect(readFileSync(join(workspace(), "objs/bucket/k"), "utf8")).toBe("v");
    expect((await cli(["object", "put", "bucket", "k", "v"], { OBJECT_BACKEND: "memory" })).out).toEqual([sha("v")]);
    expect((await cli(["object", "get", "bucket", "k"], { OBJECT_BACKEND: "memory" })).code).toBe(3);
  });
});

describe("UC-TS-OBJ-N1 object commands (e2e)", () => {
  it("invalid bucket or key → 2", async () => {
    for (const bucket of ["ab", "Abc", "-ab", "ab-", "a_b", "a".repeat(64), "abc\n", " abc"]) {
      expect(await cli(["object", "get", bucket, "k"])).toEqual({ code: 2, out: [], err: [`error: invalid bucket ${bucket}`] });
      expect((await cli(["object", "put", bucket, "k", "v"], { OBJECT_BACKEND: "memory" })).code).toBe(2);
      expect((await cli(["object", "get", bucket, "k"], { OBJECT_BACKEND: "memory" })).code).toBe(2);
    }
    expect((await cli(["object", "get", "0" + "a".repeat(61) + "9", "k"])).code).toBe(3);
    for (const key of BAD_KEYS) {
      expect(await cli(["object", "get", "bucket", key])).toEqual({ code: 2, out: [], err: [`error: invalid key ${key}`] });
      expect((await cli(["object", "put", "bucket", key, "v"], { OBJECT_BACKEND: "memory" })).code).toBe(2);
      expect((await cli(["object", "get", "bucket", key], { OBJECT_BACKEND: "memory" })).code).toBe(2);
    }
  });

  it("missing object or root → 3; malformed sidecar → 2", async () => {
    expect(await cli(["object", "get", "bucket", "k"])).toEqual({ code: 3, out: [], err: ["error: missing object bucket/k"] });
    expect(await cli(["object", "put", "bucket", "k", "v"], { OBJECT_ROOT: "missing" })).toEqual({
      code: 3,
      out: [],
      err: [`error: store root missing: ${join(workspace(), "missing")}`],
    });
    write("data/objects/bucket/k", "v");
    for (const sidecar of ["{", "[]", JSON.stringify({ contentType: 1 })]) {
      write("data/objects/bucket/k.meta.json", sidecar);
      expect(await cli(["object", "get", "bucket", "k"])).toEqual({
        code: 2,
        out: [],
        err: ["error: malformed object metadata bucket/k"],
      });
    }
  });

  it("bad arity, unknown action and unknown backend → 2", async () => {
    for (const argv of [
      ["object"],
      ["object", "put", "bucket", "k"],
      ["object", "put", "bucket", "k", "b", "t", "x"],
      ["object", "get", "bucket"],
      ["object", "get", "bucket", "k", "x"],
      ["object", "rm", "bucket", "k"],
    ]) {
      expect((await cli(argv)).err).toEqual([expect.stringMatching(/^error: usage: /)]);
    }
    expect((await cli(["object", "get", "bucket", "k"], { OBJECT_BACKEND: "toString" })).code).toBe(2);
  });
});
