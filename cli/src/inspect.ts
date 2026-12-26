import * as fs from "fs";
import { D2R_VERSION, D2R_WRITE_VERSION } from "./constants-loader";
import { readItems } from "@dschu012/d2s/lib/d2/items";
import { BitReader } from "@dschu012/d2s/lib/binary/bitreader";
import { isCached, loadData } from "./data-fetcher";
import type { IConstantData } from "@dschu012/d2s/lib/d2/types";

// Cached lookup maps — built once on first use, O(1) per lookup after that.
let reqLvlMaps: {
  baseByCode: Map<string, number>;       // item code → base levelreq
  reqStrByCode: Map<string, number>;     // item code → reqstr
  reqDexByCode: Map<string, number>;     // item code → reqdex
  uniqueById: Map<number, number>;       // unique *ID → lvl req
  setById: Map<number, number>;          // set *ID → lvl req
  pfxByGameId: Map<number, number>;      // prefix game ID → levelreq
  sfxByGameId: Map<number, number>;      // suffix game ID → levelreq
  pfxNameByGameId: Map<number, string>;  // prefix game ID → Name
  sfxNameByGameId: Map<number, string>;  // suffix game ID → Name
} | null = null;

function buildReqLvlMaps(): typeof reqLvlMaps {
  if (reqLvlMaps) return reqLvlMaps;
  if (!isCached()) return null;

  const baseByCode = new Map<string, number>();
  const reqStrByCode = new Map<string, number>();
  const reqDexByCode = new Map<string, number>();
  for (const file of ["misc.json", "armor.json", "weapons.json"] as const) {
    const data = loadData(file);
    for (const entry of Object.values(data) as any[]) {
      if (entry?.code && !baseByCode.has(entry.code)) {
        baseByCode.set(entry.code, parseInt(entry.levelreq) || 0);
        reqStrByCode.set(entry.code, parseInt(entry.reqstr) || 0);
        reqDexByCode.set(entry.code, parseInt(entry.reqdex) || 0);
      }
    }
  }

  const uniqueById = new Map<number, number>();
  for (const entry of Object.values(loadData("uniqueitems.json")) as any[]) {
    if (entry?.["*ID"] != null) {
      uniqueById.set(Number(entry["*ID"]), parseInt(entry["lvl req"]) || 0);
    }
  }

  const setById = new Map<number, number>();
  for (const entry of Object.values(loadData("setitems.json")) as any[]) {
    if (entry?.["*ID"] != null) {
      setById.set(Number(entry["*ID"]), parseInt(entry["lvl req"]) || 0);
    }
  }

  function buildAffixMaps(file: "magicprefix.json" | "magicsuffix.json") {
    const data = loadData(file);
    const keys = Object.keys(data).map(Number).sort((a, b) => a - b);
    let gapKey = Infinity;
    for (let i = 0; i < keys.length - 1; i++) {
      if (keys[i + 1] - keys[i] > 1) { gapKey = keys[i] + 1; break; }
    }
    const lvlMap = new Map<number, number>();
    const nameMap = new Map<number, string>();
    for (const [k, entry] of Object.entries(data) as [string, any][]) {
      if (!entry) continue;
      const d2key = parseInt(k);
      const gameId = d2key < gapKey ? d2key + 1 : d2key;
      lvlMap.set(gameId, parseInt(entry.levelreq) || 0);
      if (entry.Name) nameMap.set(gameId, entry.Name);
    }
    return { lvlMap, nameMap };
  }

  const pfx = buildAffixMaps("magicprefix.json");
  const sfx = buildAffixMaps("magicsuffix.json");

  reqLvlMaps = {
    baseByCode,
    reqStrByCode,
    reqDexByCode,
    uniqueById,
    setById,
    pfxByGameId: pfx.lvlMap,
    sfxByGameId: sfx.lvlMap,
    pfxNameByGameId: pfx.nameMap,
    sfxNameByGameId: sfx.nameMap,
  };
  return reqLvlMaps;
}

function calcRequiredLevel(item: any): number | undefined {
  const maps = buildReqLvlMaps();
  if (!maps) return undefined;

  let reqLvl = 0;

  // Base item levelreq
  const code = item.type?.trim();
  if (code) reqLvl = Math.max(reqLvl, maps.baseByCode.get(code) ?? 0);

  // Unique item levelreq
  if (item.quality === 7 && item.unique_id != null) {
    reqLvl = Math.max(reqLvl, maps.uniqueById.get(item.unique_id) ?? 0);
  }

  // Set item levelreq
  if (item.quality === 5 && item.set_id != null) {
    reqLvl = Math.max(reqLvl, maps.setById.get(item.set_id) ?? 0);
  }

  // Magic prefix/suffix levelreq
  if (item.quality === 4) {
    const pfxId = (item as any).magic_prefix || 0;
    const sfxId = (item as any).magic_suffix || 0;
    if (pfxId > 0) reqLvl = Math.max(reqLvl, maps.pfxByGameId.get(pfxId) ?? 0);
    if (sfxId > 0) reqLvl = Math.max(reqLvl, maps.sfxByGameId.get(sfxId) ?? 0);
  }

  // Socketed items levelreq
  if (item.socketed_items?.length) {
    for (const s of item.socketed_items) {
      const sCode = s.type?.trim();
      if (sCode) reqLvl = Math.max(reqLvl, maps.baseByCode.get(sCode) ?? 0);
    }
  }

  return reqLvl > 0 ? reqLvl : undefined;
}

function calcRequiredStr(item: any): number | undefined {
  const maps = buildReqLvlMaps();
  if (!maps) return undefined;
  const code = item.type?.trim();
  if (!code) return undefined;
  const base = maps.reqStrByCode.get(code);
  if (!base || base <= 0) return undefined;
  const reduction = item.ethereal ? 10 : 0;
  const result = Math.max(0, base - reduction);
  return result > 0 ? result : undefined;
}

function calcRequiredDex(item: any): number | undefined {
  const maps = buildReqLvlMaps();
  if (!maps) return undefined;
  const code = item.type?.trim();
  if (!code) return undefined;
  const base = maps.reqDexByCode.get(code);
  if (!base || base <= 0) return undefined;
  const reduction = item.ethereal ? 10 : 0;
  const result = Math.max(0, base - reduction);
  return result > 0 ? result : undefined;
}

export async function inspectItem(filePath: string, constants: IConstantData) {
  const fileBytes = fs.readFileSync(filePath);
  if (fileBytes.length < 7 || fileBytes.length > 1024 * 1024) throw new Error("Invalid item file length");
  let buffer: ArrayBuffer;
  let detectedFormat: "d2" | "raw";

  // Auto-detect format: JM header (0x4A, 0x4D) = d2 format
  if (fileBytes.length >= 4 && fileBytes[0] === 0x4a && fileBytes[1] === 0x4d) {
    if (fileBytes.readUInt16LE(2) > (fileBytes.length - 4) / 7) throw new Error("Invalid JM count");
    detectedFormat = "d2";
    buffer = fileBytes.buffer.slice(fileBytes.byteOffset, fileBytes.byteOffset + fileBytes.byteLength);
  } else {
    // Raw format — prepend JM header + count=1
    detectedFormat = "raw";
    const wrapped = new Uint8Array(4 + fileBytes.length);
    wrapped[0] = 0x4a; // J
    wrapped[1] = 0x4d; // M
    wrapped[2] = 1;    // count (little-endian uint16)
    wrapped[3] = 0;
    wrapped.set(fileBytes, 4);
    buffer = wrapped.buffer;
  }

  // Try the installed codec first, then exports with wider durability.
  let items: Awaited<ReturnType<typeof readItems>>;
  try {
    const reader105 = new BitReader(buffer);
    items = await readItems(reader105, D2R_WRITE_VERSION, constants, { extendedStash: false });
    if (reader105.offset > buffer.byteLength * 8) throw new Error("Truncated item");
  } catch {
    const patchedProps = [...constants.magical_properties];
    patchedProps[72] = { ...patchedProps[72], sB: 10 };
    const patchedConstants = { ...constants, magical_properties: patchedProps };
    const reader99 = new BitReader(buffer);
    items = await readItems(reader99, D2R_VERSION, patchedConstants, { extendedStash: false });
    if (reader99.offset > buffer.byteLength * 8) throw new Error("Truncated item");
  }

  const result = items.map((item) => {
    const base: Record<string, unknown> = {
      type: item.type?.trim(),
      typeName: item.type_name || undefined,
      quality: item.quality,
      level: item.level,
      version: item.version,
      identified: !!item.identified,
      ethereal: !!item.ethereal,
      socketed: !!item.socketed,
      runeword: !!item.given_runeword,
      defense: item.defense_rating,
      maxDurability: item.max_durability,
      currentDurability: item.current_durability,
      quantity: item.quantity || undefined,
      totalSockets: item.total_nr_of_sockets,
      filledSockets: item.nr_of_items_in_sockets,
    };

    // Quality-specific fields
    if (item.quality === 7) base.uniqueId = item.unique_id;
    if (item.quality === 5) base.setId = item.set_id;
    if (item.given_runeword) base.runewordId = item.runeword_id;
    if (item.quality === 4) {
      const pfxId = (item as any).magic_prefix || 0;
      const sfxId = (item as any).magic_suffix || 0;
      base.magicPrefix = pfxId;
      base.magicSuffix = sfxId;
      // Resolve names: d2s constants first, d2data cache as fallback
      const maps = buildReqLvlMaps();
      const pfxName = (item as any).magic_prefix_name || (maps && pfxId ? maps.pfxNameByGameId.get(pfxId) : undefined);
      const sfxName = (item as any).magic_suffix_name || (maps && sfxId ? maps.sfxNameByGameId.get(sfxId) : undefined);
      if (pfxName) base.magicPrefixName = pfxName;
      if (sfxName) base.magicSuffixName = sfxName;
    }

    // Calculate required level from d2data (if cached)
    const reqLvl = calcRequiredLevel(item);
    if (reqLvl !== undefined) base.requiredLevel = reqLvl;

    const reqStr = calcRequiredStr(item);
    const reqDex = calcRequiredDex(item);
    if (reqStr !== undefined) base.requiredStr = reqStr;
    if (reqDex !== undefined) base.requiredDex = reqDex;

    base.magicAttributes = item.magic_attributes?.map((a) => ({
      id: a.id,
      name: a.name,
      values: a.values,
    })) ?? [];
    base.runewordAttributes = item.given_runeword
      ? item.runeword_attributes?.map((a) => ({
          id: a.id,
          name: a.name,
          values: a.values,
        })) ?? []
      : undefined;
    base.socketedItems = item.socketed_items?.map((s) => {
      try {
        return {
          type: s.type?.trim(),
          simple: !!s.simple_item,
          quality: s.quality,
          attributes: s.magic_attributes?.map((a) => ({
            id: a.id,
            name: a.name,
            values: a.values,
          })) ?? [],
        };
      } catch {
        return { type: s.type?.trim() ?? "???", simple: true, quality: s.quality ?? 0, attributes: [] };
      }
    }) ?? [];

    return base;
  });

  if (!result.length) throw new Error("Empty item list");
  return { detectedFormat, result };
}
