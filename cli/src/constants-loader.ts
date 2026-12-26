import { constants as legacy } from "@d2runewizard/d2s/lib/data/versions/99_constant_data";
import { constants } from "@d2runewizard/d2s/lib/data/versions/105_constant_data";
import { setConstantData } from "@d2runewizard/d2s";
import type { IConstantData } from "@d2runewizard/d2s/lib/d2/types";

export const D2R_VERSION = 99;
export const D2R_WRITE_VERSION = 105;
export const legacyConstants: IConstantData = legacy;

export function initConstants(): IConstantData {
  setConstantData(D2R_VERSION, legacy);
  setConstantData(D2R_WRITE_VERSION, constants);
  return constants;
}
