import { read, writeAttributes } from "@d2runewizard/d2s";
import { writeItems } from "@d2runewizard/d2s/lib/d2/items";
import type { IItem, IConstantData } from "@d2runewizard/d2s/lib/d2/types";
import { readList } from "./codec";
import { initConstants } from "./constants-loader";
import { buildItem, type ItemSpec } from "./item-builder";
import { inspectSave, checksum } from "./save";
import { profiles } from "./prefect.json";

// v105 class order. Use normal casting and human-form recovery breakpoints.
// Keep the full bonuses on armor/accessories when swapping for Battle Orders.
const fcr = [152, 200, 125, 125, 200, 163, 174, 125];
const fhr = [174, 280, 377, 200, 200, 456, 200, 377];

const config = { sortProperties: false };
const stats = (rows: number[][]) => rows.map(([id, ...values]) => ({ id, values }));

function secondary(cl: number, slot: 11 | 12, c: IConstantData): IItem {
  const common = { level: 99, stats: [] };
  const word = (itemCode: string, runewordId: number, runes: number[], mods: number[][]): ItemSpec => ({
    ...common, itemCode, quality: "normal", runewordId, sockets: runes.length,
    socketedItems: runes.map(r => ({ itemCode: "r" + String(r).padStart(2, "0") })),
    runewordAttributes: stats(mods),
  });

  let spec: ItemSpec;
  if (cl === 4) {
    // Magic Echoing Phase Blades, Warcries tab 2, Barbarian class 4.
    spec = { ...common, itemCode: "7cr", quality: "magic", magicPrefix: 489,
      stats: stats([[127, 5], [188, 2, 4, 7]]) };
  } else if (slot === 11) {
    // Warlock's Teleport comes from the main staff and needs a swap source.
    spec = word("crs", 39, [11, 8, 23, 24, 27], [
      [17, 290, 290], [74, 12], [93, 40], [97, 155, 6], [97, 149, 6], [97, 146, 4],
      ...(cl === 7 ? [[97, 54, 1]] : []), [127, 5], [152, 1],
    ]);
  } else {
    spec = word("uit", 155, [7, 10, 9, 11], [
      [3, 22], [9, 112], [32, 250], [99, 55], [105, 35], [127, 5], [147, 8], [152, 1],
    ]);
  }
  const base = c.weapon_items[spec.itemCode] ?? c.armor_items[spec.itemCode];
  const item = buildItem({ ...spec, defense: base.maxac ?? 0, maxDurability: base.durability }, c);
  return Object.assign(item, {
    categories: base.c, location_id: 1, equipped_id: slot, position_x: slot,
  });
}

function tuneSpeeds(worn: IItem[], cl: number, c: IConstantData) {
  for (const item of worn) {
    // Keep IAS on attack and trap builds. Leave movement speed unchanged.
    const skip = [99, 105];
    if (![0, 4, 6].includes(cl)) skip.push(93);
    for (const field of ["magic_attributes", "runeword_attributes"] as const) {
      if (item[field]) item[field] = item[field].filter(m => !skip.includes(m.id));
    }
  }
  for (const [id, target, slots] of [
    [105, fcr[cl], [3, 2]], [99, fhr[cl], [1, 8, 9, 10, 3]],
  ] as const) {
    let remaining: number = target;
    for (const slot of slots) {
      if (!remaining) break;
      const item = worn.find(i => i.equipped_id === slot);
      if (!item) throw new Error("Missing Prefect equipment slot " + slot);
      const amount = Math.min(100, remaining);
      item.magic_attributes.push({ id, values: [amount], name: c.magical_properties[id].s,
        description: "", visible: true, op_value: 0, op_stats: [] });
      item.magic_attributes.sort((a, b) => a.id - b.id);
      remaining -= amount;
    }
    if (remaining) throw new Error("Insufficient speed modifier slots");
  }
}

// Input is exclusively a generated Prefect template, never a live inventory.
// Older templates have 46 extra stash items now supplied by the shared page.
export async function optimizeHero(raw: Buffer): Promise<Buffer> {
  const layout = inspectSave(raw);
  const c = initConstants();
  const cl = raw[24];
  if (cl > 7 || layout.level !== 99 || ![42, 44, 88].includes(layout.itemCount)) {
    throw new Error("Expected a level 99 Prefect template");
  }
  const hero = await read(Uint8Array.from(raw), c, config);
  const list = await readList(raw.subarray(layout.itemOffset), 105, c);
  const tail = raw.subarray(layout.itemOffset + list.length);
  if (hero.header.name !== profiles[cl].name || !tail.subarray(0, 2).equals(Buffer.from("JM"))) {
    throw new Error("Invalid Prefect template");
  }
  const items = list.items.filter(i => {
    if (i.location_id === 1 && [11, 12].includes(i.equipped_id)) return false;
    return i.location_id !== 0 || i.alt_position_id !== 5 ||
      !/^(pk[123]|dhn|bey|mbr|toa|[ux]a[1-5])$/.test(i.type);
  });
  const worn = items.filter(i => i.location_id === 1);
  const placed = (type: string) => items.filter(i => i.type === type && i.location_id === 0);
  const books = placed("tbk");
  const portable = books.find(i => i.alt_position_id === 1) ?? books[0];
  const kept = [placed("leg")[0], books.find(i => i !== portable), placed("ibk")[0],
    placed("std")[0], placed("rin").find(i => i.unique_id === 122)];
  if (items.length !== 42 || worn.length !== 10 || books.length !== 2 || kept.some(i => !i) ||
      items.filter(i => i.location_id === 2 && i.type === "rvl").length !== 16) {
    throw new Error("Unexpected Prefect loadout");
  }
  Object.assign(portable, { alt_position_id: 1, position_x: 9, position_y: 2, quantity: 20 });
  kept.forEach((item, index) => Object.assign(item!, {
    alt_position_id: 5, position_x: Math.min(index, 3), position_y: index === 4 ? 1 : 0,
  }));
  for (const book of [...books, ...placed("ibk")]) book.quantity = 20;
  const titan = worn.find(i => i.type === "ama" && i.unique_id === 281);
  if (titan) titan.quantity = 120 + (titan.magic_attributes.find(m => m.id === 254)?.values[0] ?? 0);
  tuneSpeeds(worn, cl, c);
  // Issue fresh IDs on a new build. Keep existing swap IDs on a repeat pass.
  for (const slot of [11, 12] as const) {
    const swap = secondary(cl, slot, c);
    const old = list.items.find(i => i.location_id === 1 && i.equipped_id === slot);
    if (old?.id) swap.id = old.id;
    items.push(swap);
  }

  Object.assign(hero.attributes, {
    unused_stats: 0, unused_skill_points: 0, current_stamina: hero.attributes.max_stamina,
    current_hp: hero.attributes.max_hp, current_mana: hero.attributes.max_mana,
    gold: 990000, stashed_gold: 2500000,
  });
  const head = Buffer.from(raw.subarray(0, 833));
  head.writeUInt16LE(0, 22);
  head.writeUInt32LE(profiles[cl].right, 108);
  head.writeUInt32LE(0, 112);
  head.writeUInt32LE(149, 116);
  if (cl !== 4) {
    head.writeUInt32LE(155, 40 + 14 * 4);
    head.writeUInt32LE(149, 40 + 15 * 4);
  }
  const result = Buffer.concat([head, await writeAttributes(hero, c),
    raw.subarray(layout.itemOffset - 32, layout.itemOffset), await writeItems(items, 105, c, config), tail]);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(checksum(result), 12);
  const check = inspectSave(result);
  if (check.itemCount !== 44) throw new Error("Invalid Prefect item count");
  return result;
}
