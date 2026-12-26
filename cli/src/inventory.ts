import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { read } from "@d2runewizard/d2s";
import { read as readStash } from "@d2runewizard/d2s/lib/d2/stash";
import { BitReader } from "@d2runewizard/d2s/lib/binary/bitreader";
import { readItem } from "@d2runewizard/d2s/lib/d2/items";
import type { IConstantData, IItem } from "@d2runewizard/d2s/lib/d2/types";
import { checksum, inspectSave } from "./save";
import { decode, fingerprint, readList } from "./codec";

function describe(i: IItem) {
  return { code: i.type, name: i.unique_name || i.set_name || i.type_name,
    id: i.id, quality: i.quality, level: i.level, uniqueId: i.unique_id, setId: i.set_id,
    runewordId: i.runeword_id, location: i.location_id, container: i.alt_position_id,
    slot: i.equipped_id, x: i.position_x, y: i.position_y, quantity: i.quantity, materialCount: i.amount_in_shared_stash,
    stats: i.magic_attributes?.map(a => [a.id, a.values]), sockets: i.socketed_items?.map(s => s.type) };
}

async function character(bytes: Buffer, c: IConstantData) {
  const header = inspectSave(bytes);
  const { items, length } = await readList(bytes.subarray(header.itemOffset), 105, c);
  const end = header.itemOffset + length;
  if (bytes.toString("latin1", end, end + 2) !== "JM") throw new Error("Unverified end of player list");
  const hero = await read(Uint8Array.from(bytes), c, { sortProperties: false });
  if (hero.skills.length !== 30 || hero.header.level !== header.level ||
      !isDeepStrictEqual(hero.items.map(i => [i.type, i.id]), items.map(i => [i.type, i.id]))) {
    throw new Error("Character and item list disagree. Use --save for limited header inspection");
  }
  return { header, items, hero, end };
}

export async function inventory(input: string, c: IConstantData) {
  const { hero, header } = await character(readFileSync(input), c);
  return { header, name: hero.header.name, class: hero.header.class, stats: hero.attributes,
    skills: hero.skills, items: hero.items.map(describe), mercenary: (hero.merc_items ?? []).map(describe),
    corpse: (hero.corpse_items ?? []).map(describe), golem: hero.golem_item ? describe(hero.golem_item) : null };
}

function stashSectors(bytes: Buffer) {
  const sectors = [];
  let offset = 0;

  for (let page = 0; page < 6; page++) {
    const part = bytes.subarray(offset);
    if (part.length < 68 || part.readUInt32LE() !== 0xaa55aa55 || part.readUInt32LE(8) !== 105 ||
        part.toString("latin1", 64, 66) !== "JM") throw new Error("Expected six v105 shared stash sectors");
    const size = part.readUInt32LE(16);
    if (size < 68 || size > part.length || part.readUInt16LE(66) > (size - 68) / 7) {
      throw new Error("Invalid stash sector size or count");
    }
    sectors.push({ list: part.subarray(64, size), materials: !!part[20], count: part.readUInt16LE(66) });
    offset += size;
  }
  return sectors;
}

export async function stash(input: string, c: IConstantData) {
  const bytes = readFileSync(input);
  const counts = stashSectors(bytes).map(p => p.count);
  const data = await readStash(Uint8Array.from(bytes), c, 105);
  if (!isDeepStrictEqual(counts, data.pages.map(p => p.items.length))) throw new Error("Stash counts disagree");
  return { sharedGold: data.sharedGold, hardcore: data.hardcore, counts,
    pages: data.pages.map((p, index) => ({ index, materials: !!p.isStackable, items: p.items.map(describe) })) };
}

export async function extract(args: string[], c: IConstantData) {
  const [input, page, index, flag, output] = args;
  if (args.length !== 5 || flag !== "--out" || !/\.d2i$/i.test(output) || !/^\d+$/.test(index)) {
    throw new Error("Expected --extract FILE hero|PAGE INDEX --out NEW.d2i");
  }
  const bytes = readFileSync(input);
  let list: Buffer;
  if (page === "hero") {
    const { header, end } = await character(bytes, c);
    list = bytes.subarray(header.itemOffset, end);
  } else {
    if (!/^[0-5]$/.test(page)) throw new Error("Expected stash page 0..5");
    const sector = stashSectors(bytes)[Number(page)];
    if (sector.materials) throw new Error("Material page export unsupported");
    list = sector.list;
  }
  const { items, length } = await readList(list, 105, c);
  if (length !== list.length || !items[+index]) throw new Error("Invalid list or item index");
  const reader = new BitReader(Uint8Array.from(list).buffer);
  reader.SeekByte(4);
  let start = 0;
  for (let n = 0; n <= +index; n++) {
    start = reader.offset / 8;
    await readItem(reader, 105, c, { sortProperties: false });
  }
  const raw = list.subarray(start, reader.offset / 8);
  const checked = await decode(raw, c, "105");
  const item = items[+index];
  if (!isDeepStrictEqual(fingerprint(item), fingerprint(checked.items[0]))) throw new Error("Extraction mismatch");
  writeFileSync(output, raw, { flag: "wx" });
  return { outputPath: output, type: item.type, id: item.id, size: raw.length };
}

function freeSlot(items: IItem[], incoming: IItem, c: IConstantData) {
  const occupied = new Set<number>();
  function cells(item: IItem, x: number, y: number) {
    const base = c.armor_items[item.type] ?? c.weapon_items[item.type] ?? c.other_items[item.type];
    const w = base?.iw, h = base?.ih;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new Error("Unknown item size");
    if (x + w > 10 || y + h > 4) return [];
    return Array.from({ length: h * w }, (_, i) => 10 * (y + Math.floor(i / w)) + x + i % w);
  }
  for (const i of items.filter(i => i.location_id === 0 && i.alt_position_id === 1)) {
    const used = cells(i, i.position_x, i.position_y);
    if (!used.length || used.some(k => occupied.has(k))) throw new Error("Invalid existing inventory layout");
    used.forEach(k => occupied.add(k));
  }
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 10; x++) {
      const area = cells(incoming, x, y);
      if (area.length && area.every(k => !occupied.has(k))) return { x, y };
    }
  }
  throw new Error("No free inventory rectangle");
}

export async function insert(args: string[], c: IConstantData) {
  const [save, file, flag, out] = args;
  if (!/\.d2s$/i.test(save) || !/\.d2i$/i.test(file) ||
      !(args.length === 2 || (args.length === 4 && flag === "--out" && /\.d2s$/i.test(out)))) {
    throw new Error("Expected --insert HERO.d2s ITEM.d2i [--out NEW.d2s]");
  }
  const bytes = readFileSync(save);
  const { header, items, hero, end } = await character(bytes, c);
  const source = readFileSync(file);
  const incoming = await decode(source, c, "105");
  const [item] = incoming.items;
  if (incoming.items.length !== 1 || !item.id || item.simple_item || item.is_ear ||
      item._unknown_data?.chest_stackable || header.itemCount >= 65535) {
    throw new Error("Only one standalone non-simple v105 item with an ID is supported");
  }
  const ids = new Set<number>();
  function collect(i: IItem, adding: boolean) {
    if (i.id && adding && ids.has(i.id)) throw new Error("Duplicate item ID");
    if (i.id) ids.add(i.id);
    i.socketed_items?.forEach(child => collect(child, adding));
  }
  [...items, ...(hero.merc_items ?? []), ...(hero.corpse_items ?? []), hero.golem_item].filter(Boolean)
    .forEach(i => collect(i, false));
  collect(item, true);
  const { x, y } = freeSlot(items, item, c);
  const raw = Buffer.from(source.subarray(incoming.detectedFormat === "raw" ? 0 : 4));
  // Bits 35..52 encode location, equipment slot, x, y and container.
  const placement = (x << 7) | (y << 11) | (1 << 15);
  for (let n = 0; n < 18; n++) {
    const bit = 35 + n, mask = 1 << (bit % 8);
    raw[bit >> 3] = (raw[bit >> 3] & ~mask) | ((placement >> n & 1) * mask);
  }
  const copy = Buffer.concat([bytes.subarray(0, end), raw, bytes.subarray(end)]);
  copy.writeUInt16LE(header.itemCount + 1, header.itemOffset + 2);
  copy.writeUInt32LE(copy.length, 8);
  copy.writeUInt32LE(checksum(copy), 12);
  const after = await character(copy, c);
  const added = after.items[items.length];
  if (after.end !== end + raw.length || !copy.subarray(after.end).equals(bytes.subarray(end)) ||
      !added || added.position_x !== x || added.position_y !== y || added.location_id !== 0 ||
      added.alt_position_id !== 1 || added.equipped_id !== 0 || !isDeepStrictEqual(fingerprint(item), fingerprint(added))) {
    throw new Error("Insertion verification failed");
  }
  if (out) writeFileSync(out, copy, { flag: "wx" });
  return { mode: out ? "copy" : "preview", outputPath: out, x, y, type: item.type,
    before: header.itemCount, after: after.header.itemCount, offset: end, insertedBytes: raw.length };
}
