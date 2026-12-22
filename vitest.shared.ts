import { fileURLToPath } from "node:url";

export const SRC_ALIAS = {
  "@": fileURLToPath(new URL("./src", import.meta.url)),
};
