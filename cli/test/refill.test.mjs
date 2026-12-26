import test from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";
import { constants } from "@d2runewizard/d2s/lib/data/versions/105_constant_data.js";
import { writeItems } from "@d2runewizard/d2s/lib/d2/items.js";
const { refillShared } = await tsImport("../src/refill.ts", import.meta.url);
const { readList } = await tsImport("../src/codec.ts", import.meta.url);
const { buildItem } = await tsImport("../src/item-builder.ts", import.meta.url);

function page(type, body = Buffer.from("4a4d0000", "hex")) {
  const sector = Buffer.concat([Buffer.alloc(64), body]);
  [0xaa55aa55, 2, 105, 0, sector.length, type].forEach((n, i) => sector.writeUInt32LE(n, i * 4));
  return sector;
}
function fixture(list, ordinary) {
  const book = Buffer.alloc(84, 0x47);
  book.writeUInt32LE(0xc0eaedc0);
  book.writeUInt32LE(1, 4);
  return Buffer.concat([page(0, ordinary), page(0), page(0), page(0), page(0), page(1, list), page(2, book)]);
}
const encode = async items => Buffer.from(await writeItems(items, 105, constants, { sortProperties: false }));
async function contents(buf, start = 340) {
  const body = buf.subarray(start + 64, start + buf.readUInt32LE(start + 16));
  const { items } = await readList(body, 105, constants);
  return items;
}

test("empty stash refills 91 materials and five gold pages without modifying input", async () => {
  const original = fixture();
  const full = await refillShared(original);
  assert.deepEqual(original, fixture());
  assert.equal(full.length, 1684);
  const items = await contents(full);
  assert.equal(items.length, 91);
  assert.equal(new Set(items.map(i => i.type)).size, 91);
  assert.equal(items.reduce((sum, i) => sum + i.amount_in_shared_stash, 0), 6797);
  for (const i of items) {
    const gem = constants.other_items[i.type].c.includes("Gem");
    const count = gem && !/^(gp.|skz)$/.test(i.type) ? 20 : 99;
    assert.equal(i.amount_in_shared_stash, count);
    assert.equal(i.position_x + i.position_y * 16, count);
  }
  for (let j = 0; j < 5; j++) assert.equal(full.readUInt32LE(j * 68 + 12), 2_500_000);
  assert.deepEqual(full.subarray(-148), original.subarray(-148));
  assert.deepEqual(await refillShared(full), full);
});

test("ordinary equipment, Chronicle, above-target amounts, metadata and unknown stacks survive", async () => {
  const existing = await contents(await refillShared(fixture()));
  const stack = (code, amount) => ({
    ...existing.find(i => i.type === code),
    position_x: amount & 15, position_y: amount >>> 4, amount_in_shared_stash: amount,
  });
  const odd = { ...stack("rvl", 14), type: "hp1" };
  const list = await encode([stack("gcv", 85), stack("r01", 200), { ...stack("pk1", 1), level: 47 }, odd]);
  const equipment = buildItem({ itemCode: "cap", level: 10, quality: "normal", stats: [] }, constants);
  equipment.alt_position_id = 5;
  const ordinary = await encode([equipment]);
  const before = fixture(list, ordinary);
  before.writeUInt16LE(1, before.length - 148 + 70); // non-empty set collection
  before.writeUInt32LE(3_000_000, 12);
  const after = await refillShared(before);
  const items = await contents(after, 340 + ordinary.length - 4);
  assert.deepEqual(after.subarray(0, 64 + ordinary.length), before.subarray(0, 64 + ordinary.length));
  assert.deepEqual(after.subarray(-148), before.subarray(-148));
  assert.equal(items.length, 92);
  assert.deepEqual(items.slice(0, 4).map(i => [i.type, i.amount_in_shared_stash]),
    [["gcv", 85], ["r01", 200], ["pk1", 99], ["hp1", 14]]);
  assert.equal(items[2].level, 47);
  assert.deepEqual(await refillShared(after), after);
});

test("bad framing, unsupported mode, duplicate or inconsistent stacks are rejected", async () => {
  const buf = fixture();
  for (const offset of [0, 4, 8, 16, 20, 64, 340 + 20, 408 + 64, 408 + 68]) {
    const bad = Buffer.from(buf);
    bad[offset] ^= 1;
    await assert.rejects(refillShared(bad));
  }
  await assert.rejects(refillShared(buf.subarray(0, -1)));
  await assert.rejects(refillShared(Buffer.concat([buf, Buffer.alloc(1)])));
  const [item] = await contents(await refillShared(buf));
  await assert.rejects(refillShared(fixture(await encode([item, item]))), /Duplicate/);
  await assert.rejects(refillShared(fixture(await encode([{ ...item, position_x: 0 }]))), /inconsistent/);
});
