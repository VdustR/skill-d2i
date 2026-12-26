import { constants } from "@d2runewizard/d2s/lib/data/versions/105_constant_data";
import { writeItems } from "@d2runewizard/d2s/lib/d2/items";
import type { IItem } from "@d2runewizard/d2s/lib/d2/types";
import { readList } from "./codec";
import { buildItem } from "./item-builder";

// Modern Softcore v105, in misc.txt class-id order. Gem grades do not
// consistently share a prefix (notably flawless amethyst and skulls).
const gems = [
  "gcv gfv gsv gzv gpv", "gcy gfy gsy gly gpy", "gcb gfb gsb glb gpb",
  "gcg gfg gsg glg gpg", "gcr gfr gsr glr gpr", "gcw gfw gsw glw gpw",
  "skc skf sku skl skz",
];
const materials = new Map<string, { count: number; level: number }>();
function register(codes: string[], level = 0, count = 99) {
  for (const code of codes) materials.set(code, { level, count });
}
register(["rvs", "rvl"]);
for (const row of gems) {
  const codes = row.split(" ");
  register(codes.slice(0, 4), 0, 20);
  register(codes.slice(4));
}
register(Array.from({ length: 33 }, (_, i) => "r" + String(i + 1).padStart(2, "0")));
register("pk1 pk2 pk3 dhn bey mbr toa tes ceh bet fed".split(" "), 13);
register("xa1 xa2 xa3 xa4 xa5 ua1 ua2 ua3 ua4 ua5".split(" "), 41);

function split(raw: Buffer): Buffer[] {
  const pages: Buffer[] = [];
  let start = 0;
  for (const kind of [0, 0, 0, 0, 0, 1, 2]) {
    const part = raw.subarray(start);
    if (part.length < 68 || part.readUInt32LE() !== 0xaa55aa55 ||
        part.readUInt32LE(4) !== 2 || part.readUInt32LE(8) !== 105 || part[20] !== kind) {
      throw new Error("Expected Modern Softcore v105 shared stash with seven sectors");
    }
    const size = part.readUInt32LE(16);
    if (size < 68 || size > part.length) throw new Error("Invalid stash sector size");
    if (kind === 2) {
      // The high word at 70 is the set-item count, not part of the version.
      if (size < 84 || part.readUInt32LE(64) !== 0xc0eaedc0 || part.readUInt16LE(68) !== 1) {
        throw new Error("Unsupported Chronicle");
      }
    } else if (part.toString("latin1", 64, 66) !== "JM" || part.readUInt16LE(66) > (size - 68) / 7) {
      throw new Error("Invalid stash item list");
    }
    pages.push(Buffer.from(part.subarray(0, size)));
    start += size;
  }
  if (start !== raw.length) throw new Error("Unexpected bytes after Chronicle");
  return pages;
}

async function encode(items: IItem[]) {
  return Buffer.from(await writeItems(items, 105, constants, { sortProperties: false }));
}

async function readStacks(list: Buffer) {
  const { items, length } = await readList(list, 105, constants);
  if (length !== list.length || !(await encode(items)).equals(list)) {
    throw new Error("Material list cannot be losslessly decoded");
  }
  const stacks = new Map<string, IItem>();
  for (const item of items) {
    if (stacks.has(item.type) || item.location_id !== 0 || item.alt_position_id !== 5 ||
        !item._unknown_data.chest_stackable ||
        item.amount_in_shared_stash !== item.position_x + 16 * item.position_y) {
      throw new Error("Duplicate or inconsistent material stack: " + item.type);
    }
    stacks.set(item.type, item);
  }
  return stacks;
}

/** Pure transform. Only change ordinary page gold and the material list. */
export async function refillShared(raw: Buffer): Promise<Buffer> {
  const pages = split(raw);
  const stacks = await readStacks(pages[5].subarray(64));
  for (const [type, { level, count }] of materials) {
    let item = stacks.get(type);
    if (!item) {
      item = buildItem({ itemCode: type, quality: "normal", level: level || 1, stats: [] }, constants);
      Object.assign(item, { version: "101", id: 0, alt_position_id: 5,
        categories: constants.other_items[type as keyof typeof constants.other_items].c,
        simple_item: level ? 0 : 1 });
      // Both rejuvenation potion records have bit 10 set in game saves.
      if (type === "rvs" || type === "rvl") item._unknown_data.b5_10 = Uint8Array.of(0, 0, 0, 0, 0, 1);
      item._unknown_data.chest_stackable = 1;
      stacks.set(type, item);
    }
    if ((item.amount_in_shared_stash ?? 0) < count) {
      // This page stores the quantity twice, including the two position nibbles.
      item.amount_in_shared_stash = count;
      item.position_x = count & 15;
      item.position_y = count >>> 4;
    }
  }
  const list = await encode([...stacks.values()]);
  const check = await readStacks(list);
  for (const [type, item] of stacks) {
    if (check.get(type)?.amount_in_shared_stash !== item.amount_in_shared_stash) {
      throw new Error("Failed to verify material stack: " + type);
    }
  }
  pages[5] = Buffer.concat([pages[5].subarray(0, 64), list]);
  pages[5].writeUInt32LE(pages[5].length, 16);
  for (const page of pages.slice(0, 5)) page.writeUInt32LE(Math.max(page.readUInt32LE(12), 2_500_000), 12);
  return Buffer.concat(pages);
}

// Build an empty softcore stash in memory. A release must never inherit a player's Chronicle.
export async function newShared(): Promise<Buffer> {
  const pages = [0, 0, 0, 0, 0, 1, 2].map(kind => {
    const b = Buffer.alloc(kind === 2 ? 148 : 68);
    [0xaa55aa55, 2, 105, 0, b.length, kind].forEach((n, i) => b.writeUInt32LE(n, i * 4));
    if (kind === 2) {
      b.writeUInt32LE(0xc0eaedc0, 64);
      b.writeUInt16LE(1, 68);
    } else b.write("JM", 64, "ascii");
    return b;
  });
  return refillShared(Buffer.concat(pages));
}
