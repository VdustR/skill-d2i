// Network integration checks. Keep the user cache and save directory isolated.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = mkdtempSync(join(tmpdir(), "d2i-live-"));
const cli = fileURLToPath(new URL("../dist/d2i/scripts/d2i.cjs", import.meta.url));
function run(...args) {
  return JSON.parse(execFileSync(process.execPath, [cli, ...args], {
    cwd: root, stdio: "pipe", env: { ...process.env, D2I_DATA_DIR: join(root, "data") }, encoding: "utf8",
  }));
}

try {
  const { revision } = run("--setup");
  assert.equal(run("--data-status").verified, true);
  const { results } = run("--search", "--quality", "unique", "--query", "Windforce");
  assert.equal(results[0].id, 266);
  const { outputPath } = run(JSON.stringify({
    itemCode: "6lw", quality: "unique", level: 99, uniqueId: 266, outputPath: "bow.d2i",
  }));
  const [bow] = run("--read", outputPath).items;
  assert.equal(bow.uniqueId, 266);
  assert.equal(bow.requiredLevel, 73);
  assert.equal(bow.magicAttributes.length, 8);
  const spirit = run("--resolve-stats", "--id", "155", "--quality", "runeword", "--type", "shield");
  assert.deepEqual(spirit.runes, ["r07", "r10", "r09", "r11"]);
  const url = "https://raw.githubusercontent.com/crabsmadethis/d2r-horadric-tools/87a100deb92abe977265fa9b84c495f37abeb3c7/d2r_chargen/data/template.d2s";
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  assert.equal(res.status, 200);
  const original = Buffer.from(await res.arrayBuffer());
  writeFileSync(join(root, "source.d2s"), original);
  const { before, after } = run("--save", "source.d2s", "--strength", "123", "--out", "modified.d2s");
  assert.equal(before.checksum, 0x09284a97);
  assert.equal(before.strength, 25);
  assert.equal(after.strength, 123);
  run("--save", "modified.d2s", "--strength", "25", "--out", "restored.d2s");
  assert.deepEqual(readFileSync(join(root, "restored.d2s")), original);
  const base = "https://raw.githubusercontent.com/TrayHard/d2r-saver/44a40daa4c1c4a70dd762e5beb2f0c8d03477f50/test/fixtures/";
  async function fixture(name) {
    const response = await fetch(base + name, { signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    writeFileSync(join(root, name), bytes);
    return bytes;
  }
  const hero = "WarlockTest.d2s", stash = "SharedStashSoftCoreV2V105.d2i";
  const [input, originalStash] = await Promise.all([fixture(hero), fixture(stash)]);
  const loaded = run("--inventory", hero);
  assert.equal(loaded.class, "Warlock");
  assert.equal(loaded.items.length, 26);
  assert.deepEqual(run("--stash", stash).counts, [15, 7, 0, 0, 0, 56]);
  run("--extract", stash, "0", "0", "--out", "charm.d2i");
  assert.equal(run("--insert", hero, "charm.d2i").mode, "preview");
  const inserted = run("--insert", hero, outputPath, "--out", "gear.d2s");
  const edited = run("--inventory", "gear.d2s");
  assert.equal(edited.items.length, 27);
  assert.equal(edited.items.at(-1).uniqueId, 266);
  assert.deepEqual(edited.items.slice(0, -1), loaded.items);
  assert.deepEqual(edited.mercenary, loaded.mercenary);
  const copy = readFileSync(join(root, "gear.d2s"));
  const pos = loaded.header.itemOffset;
  const end = copy.length - input.length;
  assert.equal(end, inserted.insertedBytes);
  const restored = Buffer.concat([copy.subarray(0, inserted.offset), copy.subarray(inserted.offset + end)]);
  input.copy(restored, 8, 8, 16);
  input.copy(restored, pos + 2, pos + 2, pos + 4);
  assert.deepEqual(restored, input);
  run("--extract", "gear.d2s", "hero", "26", "--out", "recovered.d2i");
  assert.equal(run("--read", "recovered.d2i").items[0].uniqueId, 266);
  assert.throws(() => run("--insert", "gear.d2s", outputPath), /Duplicate item ID/);
  assert.deepEqual(readFileSync(join(root, hero)), input);
  assert.deepEqual(readFileSync(join(root, stash)), originalStash);
  console.log({ revision, bow: bow.uniqueId, runeword: spirit.name, before, after, restored: true, inserted });
} finally {
  rmSync(root, { recursive: true, force: true });
}
