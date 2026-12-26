import { constants } from "@dschu012/d2s/lib/data/versions/99_constant_data";
import { setConstantData, getConstantData } from "@dschu012/d2s";
import type { IConstantData } from "@dschu012/d2s/lib/d2/types";

export const D2R_VERSION = 99; // 0x63 — reading / game-level version

// Codec argument retained for compatibility. The installed 2.0.36 codec
// shares its post-v97 item layout across these versions.
export const D2R_WRITE_VERSION = 105;

let initialized = false;
export function initConstants(): IConstantData {
  if (!initialized) {
    // Both versions share the same stat constant data (99_constant_data).
    setConstantData(D2R_VERSION, constants);
    setConstantData(D2R_WRITE_VERSION, constants);
    initialized = true;
  }
  return getConstantData(D2R_VERSION)!;
}
