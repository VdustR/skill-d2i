import * as fs from "node:fs";
import * as path from "node:path";
import { homedir } from "node:os";
import { createHash, randomUUID } from "node:crypto";

export const PIN = "51e7826e67515f4a84583ebaa882339aeeb99758";
const root = path.resolve(process.env.D2I_DATA_DIR || path.join(homedir(), ".cache/game-d2i-skills/d2data"));
const pointer = path.join(root, "active.json");
const tables = [
  "armor.json", "weapons.json", "misc.json", "skills.json", "uniqueitems.json",
  "setitems.json", "sets.json", "magicprefix.json", "magicsuffix.json",
  "properties.json", "itemstatcost.json", "runes.json", "gems.json",
] as const;
export type DataFileName = typeof tables[number];
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function download(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

function parse(bytes: Buffer, file: DataFileName) {
  const rows = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
  const fields: Record<DataFileName, string> = {
    "armor.json": "code", "weapons.json": "code", "misc.json": "code",
    "gems.json": "code", "itemstatcost.json": "Stat", "properties.json": "code",
    "magicprefix.json": "Name", "magicsuffix.json": "Name",
    "sets.json": "index", "runes.json": "Name",
    "skills.json": "*Id", "uniqueitems.json": "*ID", "setitems.json": "*ID",
  };
  const key = fields[file];
  if (!rows || typeof rows !== "object" ||
      !Object.values(rows).some(row => row && typeof row === "object" && key in row)) {
    throw new Error(`Unexpected table layout in ${file}`);
  }
  return rows;
}

let active: string | undefined;
export function getCacheDir() {
  if (!active) {
    let dir = root;
    if (fs.existsSync(pointer)) {
      const { snapshot } = JSON.parse(fs.readFileSync(pointer, "utf8"));
      if (!/^snapshot-[a-f0-9-]{36}$/.test(snapshot)) throw new Error("Invalid cache pointer");
      dir = path.join(root, snapshot);
    }
    active = dir;
  }
  return active;
}

export function isCached() {
  return fs.existsSync(path.join(getCacheDir(), "_meta.json"));
}

export function status() {
  const dir = getCacheDir();
  if (!isCached()) return { cached: false, dir, pin: PIN };
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "_meta.json"), "utf8"));
  for (const name of tables) {
    const bytes = fs.readFileSync(path.join(dir, name));
    if (meta.hashes && meta.hashes[name] !== sha256(bytes)) throw new Error(`Checksum mismatch: ${name}`);
    parse(bytes, name);
  }
  return { cached: true, dir, pin: PIN, revision: meta.revision ?? null,
    fetchedAt: meta.fetchedAt, verified: !!meta.hashes, tables: tables.length };
}

export async function setup(revision = PIN, localDir?: string) {
  if (revision === "latest") {
    const body = await download("https://api.github.com/repos/blizzhackers/d2data/commits/master");
    revision = JSON.parse(body.toString()).sha;
  }
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Expected a full lowercase commit SHA");
  const snapshot = "snapshot-" + randomUUID();
  const dir = path.join(root, snapshot);
  const pending = path.join(root, snapshot + ".tmp");
  const hashes: Record<string, string> = {};
  let totalSize = 0;
  fs.mkdirSync(dir, { recursive: true });
  try {
    for (let i = 0; i < tables.length; i += 4) {
      const batch = await Promise.all(tables.slice(i, i + 4).map(async name => {
        const bytes = localDir ? fs.readFileSync(path.join(localDir, name))
          : await download(`https://raw.githubusercontent.com/blizzhackers/d2data/${revision}/json/${name}`);
        parse(bytes, name);
        return { name, bytes };
      }));
      for (const { name, bytes } of batch) {
        fs.writeFileSync(path.join(dir, name), bytes);
        hashes[name] = sha256(bytes);
        totalSize += bytes.length;
      }
    }
    if (localDir) revision = "local-" + sha256(Buffer.from(JSON.stringify(hashes)));
    fs.writeFileSync(path.join(dir, "_meta.json"), JSON.stringify({
      revision, fetchedAt: new Date().toISOString(), files: tables, hashes,
    }));
    fs.writeFileSync(pending, JSON.stringify({ snapshot }));
    fs.renameSync(pending, pointer);
  } catch (error) {
    fs.rmSync(pending, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  active = dir;
  cache.clear();
  return { cached: tables, totalSize, revision, dir };
}

const cache = new Map<DataFileName, any>();
export function loadData(file: DataFileName): any {
  if (!cache.has(file)) {
    const location = path.join(getCacheDir(), file);
    if (!fs.existsSync(location)) throw new Error(`Missing ${file}. Run --setup first.`);
    cache.set(file, parse(fs.readFileSync(location), file));
  }
  return cache.get(file);
}
