import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDir, addFile, fileNames, reset } from "../fakeFs.js";

vi.mock("node:fs", async () => (await import("../fakeFs.js")).fs);

const { EnvFileSecrets } = await import("../../../src/adapters/envFileSecrets.js");
const { FileObjectStore } = await import("../../../src/adapters/fileObjectStore.js");
const { FileStore } = await import("../../../src/adapters/fileStore.js");
const { FixtureCompletion } = await import("../../../src/adapters/fixtureCompletion.js");
const { JsonFileLocale } = await import("../../../src/adapters/jsonFileLocale.js");
const { VaultShapeSecrets } = await import("../../../src/adapters/vaultShapeSecrets.js");

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (data: Uint8Array | undefined): string | undefined =>
  data === undefined ? undefined : new TextDecoder().decode(data);
const sha = (value: string): string => createHash("sha256").update(value).digest("hex");
const wire = { text: "hi", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 2 } };
const request = { model: "m", messages: [{ role: "user", content: "a" }], maxTokens: 1 };

beforeEach(() => {
  reset();
});

describe("UC-TS-I18N-01 JsonFileLocale", () => {
  it("translates along the chain and negotiates against existing files", () => {
    addFile("/loc/en.json", JSON.stringify({ hi: "Hi {name}", only: "en" }));
    addFile("/loc/es.json", JSON.stringify({ hi: "Hola {name}" }));
    const locale = new JsonFileLocale("/loc");
    expect(locale.translate("hi", { name: "Ada" }, "es-MX")).toBe("Hola Ada");
    expect(locale.translate("only", {}, "es")).toBe("en");
    expect(locale.negotiate(["fr", "es_MX"])).toBe("es");
    expect(locale.negotiate(["fr"])).toBe("en");
  });
});

describe("UC-TS-I18N-N1 JsonFileLocale", () => {
  it("malformed bundle → 2, missing key → 3", () => {
    addFile("/loc/en.json", JSON.stringify({ hi: "Hi" }));
    addFile("/loc/es.json", "{");
    addFile("/loc/fr.json", JSON.stringify({ hi: 1 }));
    const locale = new JsonFileLocale("/loc");
    expect(() => locale.translate("hi", {}, "es")).toThrow(
      expect.objectContaining({ exitCode: 2, key: "error.bundle_malformed", vars: { tag: "es" } }),
    );
    expect(() => locale.negotiate(["fr"])).toThrow(expect.objectContaining({ exitCode: 2, vars: { tag: "fr" } }));
    expect(() => locale.translate("nope", {}, "en")).toThrow(expect.objectContaining({ exitCode: 3 }));
  });
});

describe("UC-TS-STORE-01 FileStore", () => {
  it("puts atomically, gets, lists sorted by prefix and deletes", () => {
    addDir("/root");
    const store = new FileStore("/root");
    store.put("b", bytes("2"));
    store.put("a/x", bytes("1"));
    store.put("a/y", bytes("3"));
    expect(fileNames()).toEqual(["/root/a/x", "/root/a/y", "/root/b"]);
    expect(text(store.get("a/x"))).toBe("1");
    expect(store.list("")).toEqual(["a/x", "a/y", "b"]);
    expect(store.list("a/")).toEqual(["a/x", "a/y"]);
    expect(store.delete("a/x")).toBe(true);
    expect(store.get("a/x")).toBeUndefined();
    expect(store.get("a")).toBeUndefined();
    expect(store.delete("a")).toBe(false);
    expect(store.delete("a/x")).toBe(false);
  });
});

describe("UC-TS-STORE-N1 FileStore", () => {
  it("invalid key → 2 (before touching the root), root missing → 3, foreign files ignored", () => {
    const missingRoot = new FileStore("/none");
    expect(() => missingRoot.get("../x")).toThrow(expect.objectContaining({ exitCode: 2 }));
    for (const call of [
      () => missingRoot.get("a"),
      () => missingRoot.put("a", bytes("1")),
      () => missingRoot.delete("a"),
      () => missingRoot.list(""),
    ]) {
      expect(call).toThrow(expect.objectContaining({ exitCode: 3, key: "error.store_root_missing", vars: { root: "/none" } }));
    }
    addDir("/root");
    addFile("/root/c~tmp", "x");
    expect(new FileStore("/root").list("")).toEqual([]);
  });
});

describe("UC-TS-SECRETS-01 EnvFileSecrets and VaultShapeSecrets", () => {
  it("reads a masked secret from each file format", () => {
    addFile("/s/.env", "TOKEN=example-token-not-real\n");
    expect(new EnvFileSecrets("/s/.env").get("TOKEN").reveal()).toBe("example-token-not-real");
    addFile("/s/v.json", JSON.stringify({ "app/db": { data: { data: { pw: "example-pass" } } } }));
    const audit = vi.fn();
    expect(new VaultShapeSecrets("/s/v.json", ["app/db"], audit).get("app/db#pw").reveal()).toBe("example-pass");
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("UC-TS-SECRETS-N1 EnvFileSecrets and VaultShapeSecrets", () => {
  it("missing file or key → 3, malformed → 2, denied path → 4 with one audit line", () => {
    expect(() => new EnvFileSecrets("/s/.env").get("TOKEN")).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.file_missing", vars: { path: "/s/.env" } }),
    );
    addFile("/s/.env", "TOKEN=x\n");
    expect(() => new EnvFileSecrets("/s/.env").get("OTHER")).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.secret_missing", vars: { name: "OTHER" } }),
    );
    const audit = vi.fn();
    const vault = new VaultShapeSecrets("/s/v.json", ["app/db"], audit);
    expect(() => vault.get("app/other#pw")).toThrow(expect.objectContaining({ exitCode: 4 }));
    expect(audit.mock.calls).toEqual([["audit event=secret-denied path=app/other"]]);
    expect(() => vault.get("app/db#pw")).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.file_missing", vars: { path: "/s/v.json" } }),
    );
    addFile("/s/v.json", "{");
    expect(() => vault.get("app/db#pw")).toThrow(
      expect.objectContaining({ exitCode: 2, key: "error.secrets_file_malformed" }),
    );
    expect(() => vault.get("bad")).toThrow(expect.objectContaining({ exitCode: 2, key: "error.secret_name_invalid" }));
    expect(audit).toHaveBeenCalledTimes(1);
  });
});

describe("UC-TS-OBJ-01 FileObjectStore", () => {
  it("puts body plus sidecar and gets body, content type and sha256 etag", () => {
    addDir("/obj");
    const objects = new FileObjectStore("/obj");
    expect(objects.putObject("bucket-1", "a/b.txt", bytes("body"), "text/plain")).toBe(sha("body"));
    expect(fileNames()).toEqual(["/obj/bucket-1/a/b.txt", "/obj/bucket-1/a/b.txt.meta.json"]);
    const object = objects.getObject("bucket-1", "a/b.txt");
    expect(text(object.body)).toBe("body");
    expect(object.contentType).toBe("text/plain");
    expect(object.etag).toBe(sha("body"));
  });
});

describe("UC-TS-OBJ-N1 FileObjectStore", () => {
  it("invalid bucket or key → 2, root or object missing → 3, malformed sidecar → 2", () => {
    const none = new FileObjectStore("/none");
    expect(() => none.getObject("B", "k")).toThrow(expect.objectContaining({ exitCode: 2, key: "error.bucket_invalid" }));
    expect(() => none.getObject("bucket", "../k")).toThrow(expect.objectContaining({ exitCode: 2, key: "error.key_invalid" }));
    expect(() => none.putObject("bucket", "k", bytes(""), "t")).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.store_root_missing", vars: { root: "/none" } }),
    );
    addDir("/obj");
    const objects = new FileObjectStore("/obj");
    expect(() => objects.getObject("bucket", "k")).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.object_missing", vars: { bucket: "bucket", key: "k" } }),
    );
    const meta = expect.objectContaining({ exitCode: 2, key: "error.object_meta_malformed", vars: { bucket: "bucket", key: "k" } });
    for (const sidecar of ["{", "[]", JSON.stringify({ contentType: 1 })]) {
      addFile("/obj/bucket/k", "x");
      addFile("/obj/bucket/k.meta.json", sidecar);
      expect(() => objects.getObject("bucket", "k")).toThrow(meta);
    }
  });
});

describe("UC-TS-LLM-01 FixtureCompletion", () => {
  it("answers from the transcript", async () => {
    addFile("/f.jsonl", JSON.stringify({ prompt: "a", response: wire }));
    await expect(new FixtureCompletion("/f.jsonl").complete(request)).resolves.toMatchObject({ text: "hi" });
  });
});

describe("UC-TS-LLM-N1 FixtureCompletion", () => {
  it("missing transcript → 3", async () => {
    await expect(new FixtureCompletion("/f.jsonl").complete(request)).rejects.toMatchObject({
      exitCode: 3,
      key: "error.file_missing",
      vars: { path: "/f.jsonl" },
    });
  });
});
