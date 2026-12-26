import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("stdio discovery, item decoding, lookup and path confinement", async () => {
  const client = new Client({ name: "d2i-test", version: "1" });
  const path = rel => fileURLToPath(new URL(rel, import.meta.url));
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [path("server.mjs")],
      env: { ...process.env, D2I_INPUT_DIR: path("../examples/cheats") },
    }));
    assert.equal((await client.listTools()).tools.length, 8);
    const call = (name, args) => client.callTool({ name, arguments: args });
    assert.equal(JSON.parse((await call("lookup", { query: "Windforce" })).content[0].text).results[0].id, 266);
    assert.equal(JSON.parse((await call("item", { file: "god-charm.d2i" })).content[0].text).items[0].type, "cm1");
    assert.equal((await call("item", { file: "../x.d2i" })).isError, true);
  } finally {
    await client.close();
  }
});
