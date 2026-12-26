import { randomInt } from "node:crypto";
import { read, writeAttributes } from "@d2runewizard/d2s";
import { writeItems } from "@d2runewizard/d2s/lib/d2/items";
import type { ID2S, IItem } from "@d2runewizard/d2s/lib/d2/types";
import data from "./prefect.json";
import { initConstants } from "./constants-loader";
import { buildItem } from "./item-builder";
import { checksum, inspectSave } from "./save";
import { optimizeHero } from "./perfect-loadout";

export const profiles = data.profiles;
type Profile = typeof profiles[number];
interface Gear {
  code: string; mods: number[][]; sockets?: string[]; unique?: number; word?: number;
  durability?: number; picture?: number; defense?: number; quantity?: number; ethereal?: boolean;
}
const catalog: Record<string, Gear> = data.catalog;

function item(key: string, hero: number): IItem {
  const c = initConstants(), g = catalog[key];
  const stats = g.mods.map(([id, ...values]) => ({
    id, values: g.unique === 400 && id === 83 ? [hero, 3] : values,
  }));
  const i = buildItem({
    itemCode: g.code, level: g.unique || g.word ? 99 : 1,
    quality: g.unique ? "unique" : "normal", uniqueId: g.unique, runewordId: g.word,
    ethereal: g.ethereal, maxDurability: g.durability, defense: g.defense, quantity: g.quantity,
    sockets: g.sockets?.length, socketedItems: g.sockets?.map(itemCode => ({ itemCode })),
    stats: g.word ? [] : stats, runewordAttributes: g.word ? stats : undefined,
  }, c);
  i.version = g.word || g.ethereal ? "100" : "101";
  i.categories = (c.other_items[g.code] || c.weapon_items[g.code] || c.armor_items[g.code]).c;
  if (g.picture !== undefined) Object.assign(i, { multiple_pictures: 1, picture_id: g.picture });
  return i;
}

// A new v105 RotW header. Keep account identifiers, saved maps and play history out of presets.
function header(p: Profile, hero: number, gear: IItem[]) {
  const h = Buffer.alloc(833);
  h.writeUInt32LE(0xaa55aa55); h.writeUInt32LE(105, 4);
  h[21] = 15;
  h.set([hero, 16, 30, 99], 24);
  h.writeUInt32LE(Math.floor(Date.now() / 1000), 32);
  h.fill(255, 36, 40);
  const s = p.skills;
  const keys = [s[5], s[4], ...s.slice(1, 4), ...s.slice(7)];
  for (let i = 0; i < 16; i++) h.writeUInt32LE(keys[i] ?? 65535, 40 + 4 * i);
  h.writeUInt32LE(p.left, 104); h.writeUInt32LE(p.right, 108);
  h.fill(255, 120, 152);
  h[154] = 128;
  h.writeUInt32LE(randomInt(1, 0xffffffff), 155);
  h.writeUInt32LE(randomInt(1, 0xffffffff), 163);
  h.writeUInt16LE(p.hireling, 169);
  h.writeUInt32LE((p.hireling === 30 ? 110 : 120) * 98 * 98 * 99, 171);
  h[248] = 3;
  for (const [j, slot] of [4, 5, 3, 1].entries()) {
    const i = gear[slot - 1], pos = 251 + 12 * j;
    h.write(i.type.padEnd(4), pos, "ascii");
    h[pos + 4] = 255; h[pos + 5] = i.quality;
    h.writeUInt16LE(i.unique_id || 0, pos + 6);
    if (initConstants().weapon_items[i.type]) h[pos + 8] = 4;
  }
  h.write(p.name, 299, "ascii");
  h.write("Woo!", 403); h[407] = 6; h.writeUInt16LE(298, 411);
  h.write("WS", 701); h[703] = 1; h[707] = 80;
  h.set([1, 119, 52, 0, 12], 781);
  // Five act blocks per difficulty. Each begins and ends with a travel flag.
  const quests = [
    [0x1001,0x101d,0x900d,0x101d,0x1055,0x101d],
    [0x101d,0x1c39,0x100d,0x1181,0x1005,0x1e25],
    [0x1001,0x10fd,0x11d9,0x1001,0x100d,0x1871],
    [0x1001,0x1301,0x1001],
    [0x9021,0x1001,0x178d,0x901d,0x132d,0x169d],
  ];
  for (let d = 0; d < 3; d++) {
    const q = 413 + d * 96;
    for (const [act, start] of [0, 8, 16, 24, 34].entries()) {
      const flags = [1, ...quests[act], act === 4 ? 0x8001 : 1];
      flags.forEach((v, j) => h.writeUInt16LE(v, q + 2 * (start + j)));
    }
    h.writeUInt16LE(1, q + 64);
    h.set([2, 1, 255, 255, 255, 255, 127], 709 + d * 24);
  }
  return h;
}

// v105 skills.txt leftskill=1 for these actions in the eight layouts.
// Right-only actions can animate without applying if marked as left skills.
const leftSkills = new Set([0, 24, 25, 30, 34, 35, 53, 64, 97, 112, 121, 147, 151, 152,
  240, 245, 251, 394, 398, 400, 401, 402]);

function controller(p: Profile) {
  const b = Buffer.alloc(900);
  b.writeUInt32LE(1);
  for (let j = 0; j < 32; j++) {
    const pos = 4 + j * 28, skill = j === 17 ? 155 : j === 18 ? 149 : p.skills[j % 16] ?? -1;
    b.writeInt32LE(skill, pos);
    b.writeInt32LE(-1, pos + 4);
    b[pos + 8] = skill === -1 || leftSkills.has(skill) ? 1 : 0;
    b[pos + 12] = 4; b[pos + 16] = 255;
  }
  return b;
}

export async function generatePerfect(p: Profile, mapId?: number) {
  const hero = profiles.indexOf(p), c = initConstants();
  if (hero < 0 || c.classes[hero].n !== p.hero) throw new Error("Invalid profile");
  const worn = (key: string, slot: number) => Object.assign(item(key, hero), {
    location_id: 1, equipped_id: slot, position_x: slot, position_y: 0, alt_position_id: 0,
  });
  const gear = p.gear.map((k, j) => worn(k, j + 1));
  const merc = p.merc.map((k, j) => worn(k, [1, 3, 4][j]));
  const stored = data.storage.map(({item: k, bag, x, y}) => Object.assign(item(k, hero), {
    location_id: 0, alt_position_id: bag, position_x: x, position_y: y,
  }));
  const belt = Array.from({length: 16}, (_, x) => Object.assign(buildItem({
    itemCode: "rvl", quality: "normal", level: 1, stats: [],
  }, c), {version: "101", simple_item: 1, location_id: 2, position_x: x, position_y: 0}));
  const attributes = {
    strength: 500, dexterity: 500, vitality: 500, energy: 500, level: 99, experience: 3520485254,
    current_hp: 8191, max_hp: 8191, current_mana: 8191, max_mana: 8191,
    current_stamina: 2000, max_stamina: 2000, gold: 990000, stashed_gold: 2500000,
  };
  const encode = (items: IItem[]) => writeItems(items, 105, c, { sortProperties: false });
  const seed = Buffer.concat([
    header(p, hero, gear), await writeAttributes({ attributes } as unknown as ID2S, c),
    Buffer.from("if"), Buffer.alloc(30, 20), await encode([...gear, ...stored, ...belt]),
    Buffer.from("4a4d00006a66", "hex"), await encode(merc), Buffer.from("6b660001006c660000", "hex"),
  ]);
  if (mapId !== undefined) seed.writeUInt32LE(mapId, 155);
  seed.writeUInt32LE(seed.length, 8); seed.writeUInt32LE(checksum(seed), 12);
  const save = await optimizeHero(seed);
  const info = inspectSave(save);
  const h = await read(Uint8Array.from(save), c, {sortProperties: false});
  if (h.header.name !== p.name || h.header.class !== p.hero || info.itemCount !== 44 ||
      h.items.filter(i => i.location_id === 1).length !== 12 || h.merc_items.length !== 3 ||
      h.attributes.unused_stats || h.attributes.unused_skill_points) throw new Error("Invalid perfect save");
  return { save, ctl: controller(p) };
}
