import { readFileSync, writeFileSync } from "node:fs";

// Restricted to the v105 layout verified against the public chargen template.
// Leave the variable-length item lists and all unknown fields opaque.
const start = 0x343 * 8;
const widths = [10, 10, 10, 10, 10, 8, 21, 21, 21, 21, 21, 21, 7, 32, 25, 25];

export function checksum(bytes: Buffer) {
  let sum = 0;
  for (const [i, byte] of bytes.entries()) {
    sum = ((sum << 1) + (sum >>> 31) + (i >= 12 && i < 16 ? 0 : byte)) >>> 0;
  }
  return sum;
}

export function inspectSave(bytes: Buffer) {
  function expect(offset: number, marker: string) {
    if (!bytes.subarray(offset, offset + marker.length).equals(Buffer.from(marker))) {
      throw new Error(`Unsupported layout at ${offset}: expected ${marker}`);
    }
  }
  if (bytes.length < 900 || bytes.readUInt32LE(0) !== 0xaa55aa55) throw new Error("Invalid D2S header");
  const version = bytes.readUInt32LE(4);
  if (version !== 105) throw new Error("Only the tested v105 layout is supported");
  if (bytes.readUInt32LE(8) !== bytes.length) throw new Error("Incorrect file size");
  if (bytes.readUInt32LE(12) !== checksum(bytes)) throw new Error("Checksum mismatch");
  expect(403, "Woo!");
  expect(701, "WS");
  expect(833, "gf");
  let pos = start;
  function read(width: number) {
    if (pos + width > bytes.length * 8) throw new Error("Truncated stat stream");
    let value = 0;
    for (let i = 0; i < width; i++, pos++) {
      value += ((bytes[pos >> 3] >> (pos & 7)) & 1) * 2 ** i;
    }
    return value;
  }
  const stats = new Map<number, number>();
  let strengthBit = -1;
  for (;;) {
    const id = read(9);
    if (id === 511) break;
    if (id >= widths.length || stats.has(id)) throw new Error("Unknown or repeated stat");
    if (id === 0) strengthBit = pos;
    stats.set(id, read(widths[id]));
  }
  const level = stats.get(12);
  if (!level || level > 99 || level !== bytes[0x1b] || strengthBit < 0) throw new Error("Unexpected character stats");
  let skills = Math.ceil(pos / 8);
  const limit = skills + 9;
  while (skills < limit && bytes[skills] === 0) skills++;
  expect(skills, "if");
  expect(skills + 32, "JM");
  return { itemOffset: skills + 32, version, size: bytes.length, level, strength: stats.get(0)!, strengthBit,
    itemCount: bytes.readUInt16LE(skills + 34), checksum: bytes.readUInt32LE(12) };
}

export function saveCommand(args: string[]) {
  const [input, flag, value, outFlag, destination] = args;
  if (!input || !/\.d2s$/i.test(input)) throw new Error("Expected --save character.d2s");
  const bytes = readFileSync(input);
  const before = inspectSave(bytes);
  if (args.length === 1) return { mode: "inspect", before };
  if (flag !== "--strength" || !/^\d+$/.test(value) || +value < 1 || +value > 1023 ||
      !(args.length === 3 || (args.length === 5 && outFlag === "--out" && /\.d2s$/i.test(destination)))) {
    throw new Error("Expected --strength 1..1023 [--out new.d2s]");
  }
  const copy = Buffer.from(bytes);
  for (let i = 0; i < 10; i++) {
    const bit = before.strengthBit + i;
    const mask = 1 << (bit & 7);
    if (+value & (1 << i)) copy[bit >> 3] |= mask;
    else copy[bit >> 3] &= ~mask;
  }
  copy.writeUInt32LE(checksum(copy), 12);
  const after = inspectSave(copy);
  if (after.strength !== +value) throw new Error("Save verification failed");
  if (destination) writeFileSync(destination, copy, { flag: "wx" });
  return { mode: destination ? "copy" : "preview", before, after, destination };
}
