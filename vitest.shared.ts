import { fileURLToPath } from "node:url";

export const SRC_ALIAS = [
  { find: "@tests", replacement: fileURLToPath(new URL("./tests", import.meta.url)) },
  { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
];
