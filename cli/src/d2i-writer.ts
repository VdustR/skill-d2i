import type { IItem, IConstantData } from "@d2runewizard/d2s/lib/d2/types";
import { D2R_WRITE_VERSION } from "./constants-loader";

import { writeItems } from "@d2runewizard/d2s/lib/d2/items";

export type D2iFormat = "d2" | "raw";

/**
 * Serialize one or more IItem objects into D2I binary format.
 *
 * format:
 *   "d2"  (default) — "JM" header (2 bytes) + uint16 item count + item bytes
 *   "raw" — raw item bytes only (for D2RuneWizard Hero Editor import)
 */
export async function writeD2i(
  items: IItem[],
  constants: IConstantData,
  format: D2iFormat = "d2",
): Promise<Uint8Array> {
  const full: Uint8Array = await writeItems(items, D2R_WRITE_VERSION, constants, { extendedStash: false });
  if (format === "raw") {
    return full.slice(4);
  }
  return full;
}
