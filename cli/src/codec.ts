import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { readItems } from "@d2runewizard/d2s/lib/d2/items";
import { BitReader } from "@d2runewizard/d2s/lib/binary/bitreader";
import type { IConstantData, IItem } from "@d2runewizard/d2s/lib/d2/types";
import { legacyConstants } from "./constants-loader";
import { writeD2i } from "./d2i-writer";

export async function readList(bytes: Buffer, version: number, constants: IConstantData) {
  if (bytes.length < 4 || bytes.toString("latin1", 0, 2) !== "JM" ||
      bytes.readUInt16LE(2) > (bytes.length - 4) / 7) throw new Error("Invalid JM list");
  const reader = new BitReader(Uint8Array.from(bytes).buffer);
  const items = await readItems(reader, version, constants, { extendedStash: false, sortProperties: false });
  if (reader.offset % 8 || reader.offset > bytes.length * 8 || items.length !== bytes.readUInt16LE(2)) {
    throw new Error("Truncated item list");
  }
  return { items, length: reader.offset / 8 };
}

export async function decode(bytes: Buffer, constants: IConstantData, mode = "auto") {
  if (bytes.length < 7 || bytes.length > 1024 * 1024 || bytes.readUInt32LE() === 0xaa55aa55) {
    throw new Error("Expected a standalone item file. Use --stash for shared stashes");
  }
  const detectedFormat = bytes.toString("latin1", 0, 2) === "JM" ? "d2" : "raw";
  const list = detectedFormat === "raw" ? Buffer.concat([Buffer.from([74, 77, 1, 0]), bytes]) : bytes;
  const props = legacyConstants.magical_properties.slice();
  props[72] = { ...props[72], sB: 10 };
  const options = [
    ["105", 105, constants], ["99", 99, legacyConstants],
    ["99-wide", 99, { ...legacyConstants, magical_properties: props }],
  ] as const;
  const errors = [];
  for (const [codec, version, data] of options) {
    if (mode !== "auto" && mode !== codec) continue;
    try {
      const { items, length } = await readList(list, version, data);
      if (!items.length || length !== list.length) throw new Error("Empty list or trailing bytes");
      return { items, detectedFormat, codec } as const;
    } catch (err) {
      errors.push(codec + ": " + String(err));
    }
  }
  throw new Error("Cannot decode item. " + errors.join(", "));
}

export function decodeFile(file: string, constants: IConstantData) {
  return decode(readFileSync(file), constants);
}

// Ignore derived descriptions and codec-specific padding. Compare nested content.
export function fingerprint(item: IItem): unknown {
  const stats = (rows: IItem["magic_attributes"]) => rows?.map(a => [a.id, a.values]) ?? [];
  return {
    type: item.type, id: item.id, quality: item.quality, level: item.level, version: item.version,
    unique: item.unique_id, set: item.set_id, runeword: item.runeword_id,
    prefix: item.magic_prefix, suffix: item.magic_suffix, quantity: item.quantity,
    identified: item.identified, ethereal: item.ethereal, defense: item.defense_rating,
    durability: [item.max_durability, item.current_durability], sockets: item.total_nr_of_sockets,
    stats: stats(item.magic_attributes), bonuses: stats(item.runeword_attributes),
    setStats: item.set_attributes?.map(stats) ?? [], children: item.socketed_items?.map(fingerprint) ?? [],
  };
}

export async function convert(args: string[], constants: IConstantData) {
  const [file, flag, source, out, dest] = args;
  if (args.length !== 5 || flag !== "--from" || !["99", "99-wide"].includes(source) ||
      out !== "--out" || !/\.d2i$/i.test(dest)) {
    throw new Error("Expected --convert FILE --from 99|99-wide --out NEW.d2i");
  }
  const { items, detectedFormat } = await decode(readFileSync(file), constants, source);
  const expected = items.map(fingerprint);
  const bytes = Buffer.from(await writeD2i(items, constants, detectedFormat));
  const actual = await decode(bytes, constants, "105");
  if (!isDeepStrictEqual(expected, actual.items.map(fingerprint))) throw new Error("Conversion changed item properties");
  writeFileSync(dest, bytes, { flag: "wx" });
  return { source, codec: "105", detectedFormat, count: items.length, outputPath: dest };
}
