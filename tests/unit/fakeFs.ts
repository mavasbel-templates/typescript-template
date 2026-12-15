/**
 * In-memory stand-in for the parts of node:fs the adapters use, so the unit
 * tier does no I/O. Paths are compared exactly as the adapters build them.
 */

import { dirname, relative } from "node:path";

const files = new Map<string, Buffer>();
const dirs = new Set<string>();

function enoent(path: string): Error {
  return Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" });
}

export function reset(): void {
  files.clear();
  dirs.clear();
}

export function addDir(path: string): void {
  dirs.add(path);
}

export function addFile(path: string, data: string | Uint8Array): void {
  files.set(path, Buffer.from(data));
}

export function fileNames(): string[] {
  return [...files.keys()].sort();
}

export const fs = {
  existsSync: (path: string): boolean => files.has(path) || dirs.has(path),
  statSync: (path: string) => ({ isFile: (): boolean => files.has(path) }),
  readFileSync: (path: string, encoding?: string): Buffer | string => {
    const data = files.get(path);
    if (data === undefined) {
      throw enoent(path);
    }
    return encoding === "utf8" ? data.toString("utf8") : Buffer.from(data);
  },
  writeFileSync: (path: string, data: string | Uint8Array): void => {
    if (!dirs.has(dirname(path))) {
      throw enoent(path);
    }
    files.set(path, Buffer.from(data));
  },
  renameSync: (from: string, to: string): void => {
    const data = files.get(from);
    if (data === undefined) {
      throw enoent(from);
    }
    files.delete(from);
    files.set(to, data);
  },
  rmSync: (path: string): void => {
    files.delete(path);
  },
  mkdirSync: (path: string, options?: { recursive?: boolean }): void => {
    if (options?.recursive !== true) {
      if (dirs.has(path) || !dirs.has(dirname(path))) {
        throw enoent(path);
      }
      dirs.add(path);
      return;
    }
    for (let current = path; !dirs.has(current) && current !== dirname(current); current = dirname(current)) {
      dirs.add(current);
    }
  },
  readdirSync: (root: string, options?: { recursive?: boolean }): string[] =>
    [...dirs, ...files.keys()]
      .filter((path) => path.startsWith(`${root}/`))
      .map((path) => relative(root, path))
      .filter((name) => options?.recursive === true || !name.includes("/"))
      .reverse(),
};
