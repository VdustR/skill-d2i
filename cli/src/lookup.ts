import type { IConstantData } from "@d2runewizard/d2s/lib/d2/types";

// --lookup: fuzzy search constants by name (no d2data needed)
interface LookupResult {
  name: string;
  code: string;
  id: number;
  category: "unique" | "set" | "runeword" | "armor" | "weapon" | "other";
}

export function lookup(query: string, constants: IConstantData): LookupResult[] {
  const q = query.toLowerCase();
  const results: LookupResult[] = [];

  for (const [id, v] of Object.entries(constants.unq_items)) {
    if (v && (v as any).n?.toLowerCase().includes(q)) {
      results.push({ name: (v as any).n, code: (v as any).c, id: parseInt(id), category: "unique" });
    }
  }
  for (const [id, v] of Object.entries(constants.set_items)) {
    if (v && (v as any).n?.toLowerCase().includes(q)) {
      results.push({ name: (v as any).n, code: (v as any).c, id: parseInt(id), category: "set" });
    }
  }
  for (const [id, v] of Object.entries(constants.runewords)) {
    if (v && (v as any).n?.toLowerCase().includes(q)) {
      results.push({ name: (v as any).n, code: "", id: parseInt(id), category: "runeword" });
    }
  }
  for (const [code, v] of Object.entries(constants.armor_items as Record<string, any>)) {
    if (v?.n?.toLowerCase().includes(q)) {
      results.push({ name: v.n, code, id: 0, category: "armor" });
    }
  }
  for (const [code, v] of Object.entries(constants.weapon_items as Record<string, any>)) {
    if (v?.n?.toLowerCase().includes(q)) {
      results.push({ name: v.n, code, id: 0, category: "weapon" });
    }
  }
  for (const [code, v] of Object.entries(constants.other_items as Record<string, any>)) {
    if (v?.n?.toLowerCase().includes(q)) {
      results.push({ name: v.n, code, id: 0, category: "other" });
    }
  }
  return results;
}
