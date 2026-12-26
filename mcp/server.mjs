import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpathSync, statSync } from "node:fs";
import { dirname, basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/d2i/scripts/d2i.cjs", import.meta.url));
const server = new McpServer({ name: "d2i", version: "0.3.0" });
const invoke = promisify(execFile);
const root = process.env.D2I_INPUT_DIR && realpathSync(process.env.D2I_INPUT_DIR);
const file = z.string().max(200).regex(/^[^/\\:]+\.d2[si]$/i);
function input(name) {
  if (!root || basename(name) !== name) throw new Error("Set D2I_INPUT_DIR and supply a direct child filename");
  const path = realpathSync(join(root, name));
  if (dirname(path) !== root || !statSync(path).isFile()) throw new Error("File outside input directory");
  return path;
}
function tool(name, description, inputSchema, args) {
  server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint: true } }, async params => {
    try {
      const { stdout } = await invoke(process.execPath, [cli, ...args(params)], {
        windowsHide: true, timeout: 15000, maxBuffer: 4194304,
      });
      return { content: [{ type: "text", text: stdout.trim() }] };
    } catch (err) {
      return { isError: true, content: [{ type: "text", text: err.stderr || err.message }] };
    }
  });
}
tool("lookup", "Look up D2R item names", { query: z.string().min(1) }, a => ["--lookup", a.query]);
tool("search", "Search installed game tables", { query: z.string().min(1), limit: z.number().int().min(1).max(50).default(10) },
  a => ["--search", "-q", a.query, "--limit", String(a.limit)]);
tool("data_status", "Check the active game tables", {}, () => ["--data-status"]);
for (const [name, command, description] of [
  ["item", "--read", "Read one standalone item file"],
  ["character", "--inventory", "Inspect character gear, skills and mercenary"],
  ["stash", "--stash", "Inspect a shared stash"],
]) tool(name, description, { file }, a => [command, input(a.file)]);
tool("preview_insert", "Check free space and preview insertion without writing a save",
  { hero: file, item: file }, a => ["--insert", input(a.hero), input(a.item)]);
tool("preview_strength", "Preview base strength without writing a save",
  { hero: file, strength: z.number().int().min(1).max(1023) },
  a => ["--save", input(a.hero), "--strength", String(a.strength)]);
await server.connect(new StdioServerTransport());
