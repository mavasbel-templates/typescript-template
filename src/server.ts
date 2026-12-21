#!/usr/bin/env node
/** Executable entry of the HTTP API. */

import { startApi } from "./composition.js";

/** Bound server handle; tests close it directly. */
export const handle = await startApi();
