import charm from "../../examples/cheats/GodCharm.json";
import { newShared } from "./refill";
import { perfectCommand } from "./perfect-command";
import * as fs from "fs";
import { initConstants } from "./constants-loader";
import { ItemSpec } from "./item-builder";
import { D2iFormat } from "./d2i-writer";
import { setup as fetchData, status, isCached, loadData } from "./data-fetcher";
import { search, SearchFilters } from "./search";
import { resolveItem, resolveRuneword } from "./prop-resolver";

import { extract, insert, inventory, stash } from "./inventory";
import { convert } from "./codec";
import { fatal } from "./errors";
import { inspectItem } from "./inspect";
import { generateOne } from "./generate";
import { lookup } from "./lookup";
import { saveCommand } from "./save";

function parseSpec(args: string[]): ItemSpec | ItemSpec[] {
  let raw: string;
  if (args[0] === "--file") {
    const filePath = args[1];
    if (!filePath) fatal("Missing file path after --file", "MISSING_ARG");
    if (!fs.existsSync(filePath)) fatal(`File not found: ${filePath}`, "FILE_NOT_FOUND");
    raw = fs.readFileSync(filePath, "utf-8");
  } else if (args[0]) {
    raw = args[0];
  } else {
    fatal("Usage: node d2i.cjs [--setup | --lookup <name> | --search <filters> | --read <file.d2i> | --file <spec.json>]", "MISSING_ARG");
  }
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    fatal("Invalid JSON input", "INVALID_JSON");
  }
}

function parseSearchArgs(args: string[]): SearchFilters {
  const filters: SearchFilters = {};
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--id":
        i++;
        break;
      case "--query":
      case "-q":
        filters.query = args[++i];
        break;
      case "--class":
      case "-c":
        filters.class = args[++i];
        break;
      case "--type":
      case "-t":
        filters.type = args[++i];
        break;
      case "--quality":
        filters.quality = args[++i] as SearchFilters["quality"];
        break;
      case "--min-level": {
        const v = parseInt(args[++i]);
        if (!isNaN(v)) filters.minLevel = v;
        break;
      }
      case "--max-level": {
        const v = parseInt(args[++i]);
        if (!isNaN(v)) filters.maxLevel = v;
        break;
      }
      case "--limit": {
        const v = parseInt(args[++i]);
        if (!isNaN(v)) filters.limit = v;
        break;
      }
      default:
        // Treat remaining as query if no flag
        if (!args[i].startsWith("-") && !filters.query) {
          filters.query = args.slice(i).join(" ");
          i = args.length;
        }
        break;
    }
  }
  return filters;
}

function ensureCached(): void {
  if (!isCached()) {
    fatal("d2data not cached. Run with --setup first.", "NOT_CACHED");
  }
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  const constants = initConstants();

  switch (cmd) {
    case "--god-charm": {
      const [, flag, outputPath, option, mode] = args;
      if (flag !== "--out" || !outputPath?.endsWith(".d2i") ||
          !(args.length === 3 || (args.length === 5 && option === "--teleport" &&
            (mode === "skill" || mode === "charges")))) {
        throw new Error("Expected --out NEW.d2i [--teleport skill|charges]");
      }
      const stats = [...charm.stats];
      if (mode === "skill") stats.push({ id: 97, values: [54, 1] });
      if (mode === "charges") stats.push({ id: 204, values: [1, 54, 255, 255] });
      const result = await generateOne({ ...charm, stats, quality: "magic", format: "raw", outputPath }, constants, "raw");
      console.log(JSON.stringify({ success: true, ...result, teleport: mode ?? "off" }));
      return;
    }
    case "--new-shared": {
      const outputPath = args[2];
      if (args.length !== 3 || args[1] !== "--out" || !/\.d2i$/i.test(outputPath)) {
        throw new Error("Expected --out NEW.d2i");
      }
      const file = await newShared();
      fs.writeFileSync(outputPath, file, {flag: "wx"});
      console.log(JSON.stringify({ success: true, outputPath, fileSize: file.length }));
      return;
    }
    case "--perfect":
    case "--reset-class":
    case "--refill-shared":
      console.log(JSON.stringify({ success: true, ...await perfectCommand(args) }));
      return;
    case "--help":
      console.log("d2i --god-charm --out NEW.d2i [--teleport skill|charges] | --new-shared --out NEW.d2i | --perfect CLASS|all --out NEW_DIR | --reset-class CLASS --dir DIR [--apply --backup NEW_DIR] | --refill-shared FILE [--out NEW.d2i | --apply --backup NEW_DIR] | --setup | --update-data [--revision SHA] | --import-data DIR | --data-status | --lookup NAME | --lookup-skill NAME | --search [filters] | --resolve-stats --quality Q --id N | --read FILE | --file SPEC [--format raw|d2] | --convert FILE --from 99|99-wide --out NEW.d2i | --inventory HERO.d2s | --stash SHARED.d2i | --extract FILE hero|PAGE INDEX --out NEW.d2i | --insert HERO.d2s ITEM.d2i [--out NEW.d2s] | --save FILE [--strength N [--out NEW.d2s]]");
      return;
    case "--data-status":
      console.log(JSON.stringify({ success: true, ...status() }));
      return;
    case "--save":
      console.log(JSON.stringify({ success: true, ...saveCommand(args.slice(1)) }));
      return;
    case "--import-data":
      if (args.length !== 2 || !args[1]) fatal("Expected local JSON directory", "MISSING_ARG");
      console.log(JSON.stringify({ success: true, ...await fetchData(undefined, args[1]) }));
      return;
    case "--setup":
    case "--update-data": {
      if (args.length !== 1 && !(args.length === 3 && args[1] === "--revision")) {
        fatal("Expected [--revision <sha>]", "INVALID_ARG");
      }
      const result = await fetchData(args[2] ?? (cmd === "--update-data" ? "latest" : undefined));
      const totalKb = (result.totalSize / 1024).toFixed(0);
      process.stdout.write(
        JSON.stringify({ success: true, files: result.cached, revision: result.revision, dir: result.dir, totalSize: `${totalKb}KB` }) + "\n"
      );
      return;
    }

    case "--lookup": {
      const query = args.slice(1).join(" ");
      if (!query) fatal("Missing search query after --lookup", "MISSING_ARG");
      const results = lookup(query, constants);
      process.stdout.write(JSON.stringify({ success: true, query, count: results.length, results }) + "\n");
      return;
    }

    case "--lookup-skill": {
      ensureCached();
      const query = args.slice(1).join(" ").toLowerCase();
      if (!query) fatal("Missing query after --lookup-skill", "MISSING_ARG");
      const skills = loadData("skills.json");
      const results: Array<{ id: number; skill: string; charclass: string }> = [];
      for (const [, entry] of Object.entries(skills) as [string, any][]) {
        if (entry?.skill && entry["*Id"] != null) {
          if (entry.skill.toLowerCase().includes(query)) {
            results.push({
              id: parseInt(entry["*Id"]),
              skill: entry.skill,
              charclass: entry.charclass || "",
            });
          }
        }
      }
      process.stdout.write(
        JSON.stringify({ success: true, query, count: results.length, results }) + "\n"
      );
      return;
    }

    case "--search": {
      ensureCached();
      const filters = parseSearchArgs(args.slice(1));
      const results = search(filters, constants);
      process.stdout.write(
        JSON.stringify({ success: true, filters, count: results.length, results }) + "\n"
      );
      return;
    }

    case "--resolve-stats": {
      ensureCached();
      const rsArgs = parseSearchArgs(args.slice(1));
      const quality = rsArgs.quality as "unique" | "set" | "runeword";
      if (quality !== "unique" && quality !== "set" && quality !== "runeword") {
        fatal("--resolve-stats requires --quality unique, set, or runeword", "INVALID_ARG");
      }

      let itemId: number | undefined;
      for (let i = 1; i < args.length; i++) {
        if (args[i] === "--id") { itemId = parseInt(args[++i]); break; }
      }
      if (itemId == null || !Number.isInteger(itemId) || itemId < 0) fatal("--resolve-stats requires --id <numericId>", "MISSING_ARG");

      if (quality === "runeword") {
        const rwName = (constants.runewords[itemId] as any)?.n;
        if (!rwName) fatal(`Runeword not found: ${itemId}`, "NOT_FOUND");
        const validTypes = ["weapon", "helm", "shield", "armor"] as const;
        // Extract --type separately (parseSearchArgs may miss it after --id value)
        let typeArg: string | undefined;
        for (let i = 1; i < args.length; i++) {
          if (args[i] === "--type" || args[i] === "-t") { typeArg = args[++i]?.toLowerCase(); break; }
        }
        const typeCtx = typeArg && validTypes.includes(typeArg as any)
          ? (typeArg as "weapon" | "helm" | "shield" | "armor")
          : undefined;
        const rw = resolveRuneword(rwName, constants, typeCtx);
        if (!rw) fatal(`Failed to resolve runeword: ${rwName}`, "RESOLVE_ERROR");
        process.stdout.write(
          JSON.stringify({
            success: true, quality, id: itemId, name: rwName,
            runes: rw.runes, baseTypes: rw.baseTypes,
            count: rw.stats.length, stats: rw.stats,
          }) + "\n"
        );
      } else {
        const resolved = resolveItem(quality, itemId, constants);
        process.stdout.write(
          JSON.stringify({
            success: true, quality, id: itemId,
            count: resolved.stats.length, stats: resolved.stats,
            sockets: resolved.sockets,
            ...(resolved.ethereal ? { ethereal: true } : {}),
            ...(resolved.indestructible ? { indestructible: true } : {}),
          }) + "\n"
        );
      }
      return;
    }

    case "--extract":
      console.log(JSON.stringify({ success: true, ...await extract(args.slice(1), constants) }));
      return;
    case "--inventory":
    case "--stash": {
      if (args.length !== 2) fatal("Expected one file", "INVALID_ARG");
      const inspect = cmd === "--stash" ? stash : inventory;
      console.log(JSON.stringify({ success: true, ...await inspect(args[1], constants) }));
      return;
    }
    case "--insert":
      console.log(JSON.stringify({ success: true, ...await insert(args.slice(1), constants) }));
      return;
    case "--convert":
      console.log(JSON.stringify({ success: true, ...await convert(args.slice(1), constants) }));
      return;
    case "--read":
    case "--decode": {
      const filePath = args[1];
      if (!filePath) fatal("Missing file path after --read", "MISSING_ARG");
      if (!fs.existsSync(filePath)) fatal(`File not found: ${filePath}`, "FILE_NOT_FOUND");

      try {
        const { detectedFormat, codec, result } = await inspectItem(filePath, constants);
        process.stdout.write(
          JSON.stringify({
            success: true,
            file: filePath,
            detectedFormat, codec,
            count: result.length,
            items: result,
          }) + "\n"
        );
      } catch (err: any) {
        process.exitCode = 1;
        process.stderr.write(
          JSON.stringify({
            success: false,
            error: err?.message ?? String(err),
            file: filePath,
          }) + "\n"
        );
      }
      return;
    }

    default: {
      // Generate mode
      // Extract --format flag before parsing spec
      let format: D2iFormat = "raw";
      const genArgs = [...args];
      const fmtIdx = genArgs.indexOf("--format");
      if (fmtIdx !== -1) {
        const fmtVal = genArgs[fmtIdx + 1];
        if (fmtVal === "d2" || fmtVal === "raw") {
          format = fmtVal;
        } else {
          fatal(`Invalid format: ${fmtVal}. Use "d2" or "raw".`, "INVALID_FORMAT");
        }
        genArgs.splice(fmtIdx, 2);
      }

      const parsed = parseSpec(genArgs);
      const specs = Array.isArray(parsed) ? parsed : [parsed];

      if (!specs.length) fatal("Empty item batch", "INVALID_SPEC");
      const results: Array<{ outputPath: string; fileSize: number; format: string }> = [];
      for (const spec of specs) {
        const result = await generateOne(spec, constants, format);
        results.push(result);
      }

      if (Array.isArray(parsed)) {
        process.stdout.write(
          JSON.stringify({ success: true, count: results.length, results }) + "\n"
        );
      } else {
        process.stdout.write(JSON.stringify({ success: true, ...results[0] }) + "\n");
      }
      return;
    }
  }
}

main().catch((err) => {
  fatal(String(err?.message ?? err), "RUNTIME_ERROR");
});
