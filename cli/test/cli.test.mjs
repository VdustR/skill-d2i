import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = mkdtempSync(join(tmpdir(), "d2i test "));
after(() => rmSync(root, { recursive: true, force: true }));
const cli = join(root, "portable skill/scripts/d2i.cjs");
cpSync(fileURLToPath(new URL("../../dist/d2i", import.meta.url)), join(root, "portable skill"), { recursive: true });

function run(args, expected = 0, extra = []) {
  const result = spawnSync(process.execPath, [...extra, cli, ...args], {
    cwd: root, encoding: "utf8", timeout: 10000,
    env: { ...process.env, TMPDIR: root, TEMP: root, TMP: root, D2I_DATA_DIR: join(root, "data") },
  });
  assert.equal(result.status, expected, result.stderr || result.stdout);
  const body = JSON.parse(expected ? result.stderr : result.stdout);
  assert.equal(body.success, expected === 0);
  return body;
}

test("portable CLI runs outside the checkout without game data", () => {
  assert.equal(run(["--lookup", "Windforce"]).results[0].id, 266);
  assert.equal(run(["--search"], 1).code, "NOT_CACHED");
});

const spec = { itemCode: "cm1", quality: "magic", level: 40, stats: [{ id: 0, values: [2] }] };
test("legacy charm converts once, preserving all 26 stats", () => {
  const input = fileURLToPath(new URL("../../examples/cheats/god-charm.d2i", import.meta.url));
  const args = ["--convert", input, "--from", "99", "--out", "new.d2i"];
  const old = run(["--read", input]);
  assert.equal(old.codec, "99");
  run(args);
  const current = run(["--read", "new.d2i"]);
  assert.equal(current.codec, "105");
  assert.equal(current.items[0].magicAttributes.length, 26);
  assert.deepEqual(current.items, old.items);
  run(args, 1);
  run(["--stash", input], 1);
});
test("batch keeps raw and JM formats distinct, even with identical codes", () => {
  writeFileSync(join(root, "two.json"), JSON.stringify([spec, { ...spec, format: "d2" }]));
  const { results } = run(["--file", "two.json"]);
  assert.equal(results.length, 2);
  assert.notEqual(results[0].outputPath, results[1].outputPath);
  for (const [i, result] of results.entries()) {
    const { detectedFormat, items } = run(["--read", result.outputPath]);
    assert.equal(detectedFormat, i ? "d2" : "raw");
    assert.equal(items[0].type, "cm1");
    assert.deepEqual(items[0].magicAttributes[0].values, [2]);
  }
});

test("invalid inputs fail with JSON and nonzero status", () => {
  writeFileSync(join(root, "bad.d2i"), Buffer.from("JM"));
  run(["--read", "bad.d2i"], 1);
  for (const invalid of [{ level: 0 }, { sockets: 7 }, { format: "oops" }, { itemCode: "unknown" }]) {
    run([JSON.stringify({ ...spec, ...invalid })], 1);
  }
  run([JSON.stringify({ itemCode: "6lw", quality: "unique", uniqueId: 266, level: 99 })], 1);
});

function sum(b) {
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    n = (n * 2 + Number(n >= 2 ** 31) + (i >= 12 && i < 16 ? 0 : b[i])) % 2 ** 32;
  }
  return n;
}

// Synthetic header and stats. The opaque suffix deliberately contains marker-like bytes.
function fixture() {
  const b = Buffer.alloc(935);
  b.writeUInt32LE(0xaa55aa55);
  b.writeUInt32LE(105, 4);
  b.writeUInt32LE(b.length, 8);
  b[27] = 1;
  b.write("Woo!", 403);
  b.write("WS", 701);
  b.write("gf", 833);
  let p = 835 * 8;
  function put(value, width) {
    for (let i = 0; i < width; i++, p++) b[p >> 3] |= ((value >> i) & 1) << (p % 8);
  }
  put(0, 9); put(25, 10); put(12, 9); put(1, 7); put(511, 9);
  b.write("if", 841);
  b.write("JM", 873);
  b.write("gfJMif", 900);
  b.writeUInt32LE(sum(b), 12);
  return b;
}

test("preview and exclusive copy preserve every unrelated bit", () => {
  const b = fixture();
  const path = join(root, "original.d2s");
  writeFileSync(path, b);
  const args = ["--save", path, "--strength", "123"];
  assert.equal(run(args).mode, "preview");
  run([...args, "--out", path], 1);
  run([...args, "--out", "edited.d2s"]);
  run([...args, "--out", "edited.d2s"], 1);
  assert.deepEqual(readFileSync(path), b);
  const copy = readFileSync(join(root, "edited.d2s"));
  assert.equal(sum(copy), copy.readUInt32LE(12));
  assert.equal((copy.readUInt16LE(836) >> 1) & 1023, 123);
  copy.writeUInt32LE(b.readUInt32LE(12), 12);
  copy.writeUInt16LE((copy.readUInt16LE(836) & ~2046) | (25 << 1), 836);
  assert.deepEqual(copy, b);
});

test("incorrect checksum, version, marker or size blocks edits", () => {
  for (const offset of [12, 4, 833, 8]) {
    const b = fixture();
    b[offset] ^= 1;
    if (offset !== 12) b.writeUInt32LE(sum(b), 12);
    writeFileSync(join(root, "bad.d2s"), b);
    run(["--save", "bad.d2s", "--strength", "1"], 1);
  }
});

test("failed data refresh leaves previous verified snapshot usable", () => {
  const mock = join(root, "tables.cjs");
  writeFileSync(mock, `global.fetch = async url => new Response(JSON.stringify({
    row: {code:"x", "*Id":1, "*ID":1, Name:"x", index:"x", Stat:"x"}
  }));`);
  const flags = ["--require", mock];
  const { dir } = run(["--setup"], 0, flags);
  writeFileSync(mock, 'global.fetch = async url => new Response(url.endsWith("gems.json") ? "{}" : JSON.stringify({row:{code:"x","*Id":1,"*ID":1,Name:"x",index:"x",Stat:"x"}}));');
  run(["--setup"], 1, flags);
  assert.equal(run(["--data-status"]).dir, dir);
  const imported = run(["--import-data", dir]);
  assert.match(imported.revision, /^local-[a-f0-9]{64}$/);
  assert.equal(run(["--data-status"]).verified, true);
  writeFileSync(join(imported.dir, "armor.json"), "{}");
  assert.match(run(["--data-status"], 1).error, /Checksum mismatch/);
});
