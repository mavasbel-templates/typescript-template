#!/usr/bin/env bash
# Runs a command with MONGO_TEST_URL pointing at a disposable local
# mongo:8.0 container on an ephemeral loopback port; removes it on exit.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
NAME="typescript-template-mongo-$$"
cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker run -d --name "$NAME" -p 127.0.0.1::27017 mongo:8.0 >/dev/null
PORT="$(docker port "$NAME" 27017/tcp | head -n 1 | sed 's/.*://')"
export MONGO_TEST_URL="mongodb://127.0.0.1:${PORT}/?directConnection=true"
# Wait until the server accepts a connection (up to 30 s).
node --input-type=module -e '
import { MongoClient } from "mongodb";
const url = process.env.MONGO_TEST_URL;
for (let attempt = 0; attempt < 60; attempt += 1) {
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 1000 });
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    await client.close();
    process.exit(0);
  } catch {
    await client.close().catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
console.error("mongo container did not become ready");
process.exit(1);
'
exec "$@"
