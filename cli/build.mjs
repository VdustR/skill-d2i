import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = root + "dist/d2i/";
mkdirSync(out + "scripts", { recursive: true });
await build({
  entryPoints: [root + "cli/src/index.ts"],
  bundle: true, platform: "node", target: "node22", format: "cjs",
  outfile: out + "scripts/d2i.cjs",
});
const guide = readFileSync(root + "SKILL.md", "utf8")
  .replace(/skills\/d2r-(items|read|loadout)\/SKILL\.md/g, "references/$1.md")
  .replace("docs/saves.md", "references/saves.md")
  .replace("docs/perfect.md", "references/perfect.md");
writeFileSync(out + "SKILL.md", guide);
for (const file of ["LICENSE", "THIRD_PARTY.md"]) cpSync(root + file, out + file);
cpSync(root + "skills/d2r-items/references", out + "references", { recursive: true });
for (const mode of ["items", "loadout", "read"]) {
  cpSync(root + "skills/d2r-" + mode + "/SKILL.md", out + "references/" + mode + ".md");
}
cpSync(root + "docs/verification.md", out + "references/verification.md");
cpSync(root + "docs/perfect.md", out + "references/perfect.md");
cpSync(root + "docs/saves.md", out + "references/saves.md");
