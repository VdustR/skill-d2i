import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { buildItem, ItemSpec } from "./item-builder";
import { writeD2i, D2iFormat } from "./d2i-writer";
import { isCached, loadData } from "./data-fetcher";
import { resolveItem, resolveRuneword } from "./prop-resolver";
import type { IConstantData } from "@d2runewizard/d2s/lib/d2/types";
import { randomUUID } from "node:crypto";
import { fatal } from "./errors";
import { decode } from "./codec";

const bases = new Map<string, any>();
function baseByCode(code: string) {
  if (!bases.size) {
    for (const file of ["armor.json", "weapons.json"] as const) {
      for (const row of Object.values(loadData(file)) as any[]) {
        if (row?.code) bases.set(row.code, row);
      }
    }
  }
  return bases.get(code);
}

function resolveOutputPath(spec: ItemSpec): string {
  if (spec.outputPath) {
    let p = spec.outputPath;
    if (p === "~") {
      p = os.homedir();
    } else if (p.startsWith("~/")) {
      p = path.join(os.homedir(), p.slice(2));
    }
    p = p.replace(/\$\{(\w+)\}|\$(\w+)/g, (_, g1, g2) => {
      const key = g1 || g2;
      return process.env[key] ?? "";
    });
    const resolved = path.resolve(p);
    if (!resolved.endsWith(".d2i")) {
      fatal("outputPath must end with .d2i", "INVALID_OUTPUT_PATH");
    }
    return resolved;
  }
  const dir = path.join(os.tmpdir(), "d2r-items");
  fs.mkdirSync(dir, { recursive: true });
  const code = spec.itemCode.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  const ts = randomUUID();
  return path.join(dir, `${code}-${ts}.d2i`);
}

type SocketFillStrategy = NonNullable<import("./item-builder").ItemSpec["socketFill"]>;

// Socket fill: item type code per strategy
//              [weapon,   shield,   armor/helm]
const SOCKET_FILL_MAP: Record<SocketFillStrategy, [string, string, string]> = {
  mf:     ["r24", "r24", "gpy"],  // Ist / Ist / Ptopaz
  resist: ["r22", "r22", "r22"],  // Um / Um / Um
  damage: ["r27", "r30", "r30"],  // Ohm / Ber / Ber
  caster: ["r24", "r24", "r24"],  // Ist (fallback; facets need stats — use socketedItems)
  ias:    ["r13", "r13", "r13"],  // Shael
  cbf:    ["r32", "r32", "r32"],  // Cham
};

function resolveSocketFillCode(
  strategy: SocketFillStrategy,
  isWeapon: boolean,
  isShield: boolean,
): string {
  const fillCodes = SOCKET_FILL_MAP[strategy];
  if (!fillCodes) return "";
  const [weapon, shield, armorHelm] = fillCodes;
  if (isWeapon) return weapon;
  if (isShield) return shield;
  return armorHelm;
}

export async function generateOne(
  spec: ItemSpec,
  constants: IConstantData,
  formatFlag: D2iFormat,
): Promise<{ outputPath: string; fileSize: number; format: string }> {
  if (!spec || typeof spec.itemCode !== "string") {
    fatal("Missing or invalid itemCode", "INVALID_SPEC");
  }
  if (!Number.isInteger(spec.level) || spec.level < 1 || spec.level > 99 ||
      !["low","normal","superior","magic","set","rare","unique","craft"].includes(spec.quality) ||
      (spec.format != null && !["raw","d2"].includes(spec.format)) ||
      (spec.sockets != null && (!Number.isInteger(spec.sockets) || spec.sockets < 0 || spec.sockets > 6))) {
    fatal("Invalid quality, level (1..99), sockets (0..6) or format", "INVALID_SPEC");
  }
  if (spec.quality === "unique" || spec.quality === "set") {
    const id = spec.quality === "unique" ? spec.uniqueId : spec.setId;
    if (id == null || !Number.isInteger(id) || id < 0) fatal("Missing or invalid item ID", "INVALID_SPEC");
    if (!isCached() && !spec.stats?.length) fatal("Run --setup to resolve stats", "NOT_CACHED");
  }
  if (spec.runewordId != null && !isCached() && !spec.runewordAttributes?.length) {
    fatal("Run --setup to resolve runeword", "NOT_CACHED");
  }
  const trimmed = spec.itemCode.trim();
  const found =
    (constants.armor_items as Record<string, unknown>)[trimmed] ||
    (constants.weapon_items as Record<string, unknown>)[trimmed] ||
    (constants.other_items as Record<string, unknown>)[trimmed];
  if (!found || Object.prototype.hasOwnProperty.call(Object.prototype, trimmed)) {
    fatal(`Unknown item code: ${trimmed}`, "INVALID_ITEM_CODE");
  }

  // Auto-resolve base defense and durability from d2data
  if (isCached()) {
    const baseEntry = baseByCode(trimmed);
    if (baseEntry) {
      if (spec.defense == null && baseEntry.maxac != null) {
        spec.defense = parseInt(baseEntry.maxac) || 0;
      }
      if (spec.maxDurability == null && baseEntry.durability != null && !parseInt(baseEntry.nodurability)) {
        spec.maxDurability = parseInt(baseEntry.durability) || 0;
        spec.currentDurability = spec.currentDurability ?? spec.maxDurability;
      }
    }
  }

  // Auto-resolve stats and sockets from d2data
  if (isCached()) {
    const quality = spec.quality === "unique" ? "unique" : spec.quality === "set" ? "set" : null;
    const itemId = quality === "unique" ? spec.uniqueId : spec.setId;
    if (quality && itemId != null) {
      const resolved = resolveItem(quality, itemId, constants);
      if (!spec.stats || spec.stats.length === 0) {
        spec.stats = resolved.stats;
      }
      if (spec.sockets == null && resolved.sockets > 0) {
        spec.sockets = resolved.sockets;
      }
      if (resolved.indestructible) {
        spec.maxDurability = 0;
        spec.currentDurability = 0;
      }
      if (resolved.ethereal && spec.ethereal == null) {
        spec.ethereal = true;
      }
    }

    // Auto-resolve runeword composition and stats
    if (spec.runewordId != null) {
      const rwName = (constants.runewords[spec.runewordId] as any)?.n;
      if (!rwName) fatal("Unknown runeword ID", "INVALID_SPEC");
      const isWeaponBase = !!(constants.weapon_items as Record<string, unknown>)[trimmed];
      const armorEntry = (constants.armor_items as Record<string, any>)[trimmed];
      const cats: string[] = armorEntry?.c || [];
      const isShieldBase = cats.some((c: string) => c.toLowerCase().includes("shield"));
      const isHelmBase = cats.some((c: string) =>
        c.toLowerCase().includes("helm") || c.toLowerCase().includes("pelt") || c.toLowerCase().includes("primal"),
      );
      const itemTypeCtx = isWeaponBase ? "weapon" as const : isShieldBase ? "shield" as const : isHelmBase ? "helm" as const : "armor" as const;
      const rw = resolveRuneword(rwName, constants, itemTypeCtx);
      if (!rw) fatal("Unresolved runeword", "INVALID_SPEC");
      if (!spec.socketedItems || spec.socketedItems.length === 0) {
        spec.socketedItems = rw.runes.map((code) => ({ itemCode: code }));
      }
      if (spec.sockets == null) {
        spec.sockets = rw.runes.length;
      }
      if (!spec.runewordAttributes || spec.runewordAttributes.length === 0) {
        spec.runewordAttributes = rw.stats;
      }
    }
  }

  // Ensure stats array exists before applying overrides
  spec.stats = spec.stats ?? [];

  // Apply statOverrides after auto-resolve
  if (spec.statOverrides) {
    for (const [idStr, values] of Object.entries(spec.statOverrides)) {
      const id = parseInt(idStr);
      if (isNaN(id)) continue;
      const idx = spec.stats.findIndex((s) => s.id === id);
      if (idx >= 0) spec.stats[idx].values = values;
      else spec.stats.push({ id, values });
    }
  }

  // Auto-fill sockets based on socketFill strategy
  if (spec.socketFill && (spec.sockets ?? 0) > 0 && (!spec.socketedItems || spec.socketedItems.length === 0)) {
    const count = spec.sockets!;
    const isWeapon = !!(constants.weapon_items as Record<string, unknown>)[trimmed];
    const isShield = !!(constants.armor_items as Record<string, any>)[trimmed]?.c?.some(
      (cat: string) => cat.toLowerCase().includes("shield"),
    );
    const fillCode = resolveSocketFillCode(spec.socketFill, isWeapon, isShield);
    if (fillCode) {
      spec.socketedItems = Array.from({ length: count }, () => ({ itemCode: fillCode }));
    }
  }

  if (spec.sockets == null && spec.socketedItems?.length) spec.sockets = spec.socketedItems.length;
  if ((spec.socketedItems?.length ?? 0) > (spec.sockets ?? 0)) {
    fatal("Socket contents exceed available sockets", "INVALID_SPEC");
  }
  // spec.format takes precedence over --format flag
  const finalFormat = spec.format ?? formatFlag;
  const item = buildItem(spec, constants);
  const d2iBytes = await writeD2i([item], constants, finalFormat);
  const check = await decode(Buffer.from(d2iBytes), constants, "105");
  if (check.items.length !== 1 || check.items[0].type !== trimmed || check.items[0].quality !== item.quality) {
    fatal("Item failed v105 verification", "ENCODE_ERROR");
  }
  const outputPath = resolveOutputPath(spec);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, d2iBytes, { flag: "wx" });

  return { outputPath, fileSize: d2iBytes.length, format: finalFormat };
}
