import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { generatePerfect, profiles } from "./perfect";
import { refillShared } from "./refill";
import { inspectSave } from "./save";

function exclusive(file: string, data: Buffer) {
  writeFileSync(file, data, { flag: "wx" });
  if (!readFileSync(file).equals(data)) throw new Error("Write verification failed: " + file);
}

function existing(file: string) {
  if (!lstatSync(file).isFile()) throw new Error("Expected regular file: " + file);
  return readFileSync(file);
}

type Change = { file: string; before: Buffer; after: Buffer };

function closed() {
  if (process.platform !== "win32") return;
  const tasks = execFileSync(join(process.env.SystemRoot || "C:\\Windows", "System32", "tasklist.exe"),
    ["/FI", "IMAGENAME eq D2R.exe", "/FO", "CSV", "/NH"], { windowsHide: true });
  if (/D2R\.exe/i.test(tasks.toString())) throw new Error("Close D2R before applying changes");
}

function replace(file: string, from: Buffer, to: Buffer) {
  const temp = join(dirname(file), ".d2i-" + randomUUID());
  try {
    exclusive(temp, to);
    if (!existing(file).equals(from)) throw new Error("File changed while applying: " + file);
    renameSync(temp, file);
  } finally {
    if (lstatSync(temp, { throwIfNoEntry: false })) unlinkSync(temp);
  }
}

// No recursive delete, no save-directory discovery. New backups only, even on retries.
function commit(changes: Change[], options: string[]) {
  const files = changes.map(({file, before, after}) =>
    ({ file, changed: !before.equals(after), beforeBytes: before.length, afterBytes: after.length }));
  if (!options.length) return { mode: "preview", files };
  if (options.length !== 3 || options[0] !== "--apply" || options[1] !== "--backup" || !options[2]) {
    throw new Error("Expected --apply --backup NEW_DIRECTORY");
  }
  if (files.every(f => !f.changed)) return { mode: "unchanged", files };
  closed();
  const backup = resolve(options[2]);
  mkdirSync(backup);
  for (const change of changes) exclusive(join(backup, basename(change.file)), change.before);
  const done: Change[] = [];
  try {
    for (const x of changes) {
      if (x.before.equals(x.after)) continue;
      replace(x.file, x.before, x.after);
      done.push(x);
    }
    for (const x of changes) if (!existing(x.file).equals(x.after)) throw new Error("Verification failed");
  } catch (err) {
    const failed: string[] = [];
    for (const x of done.reverse()) {
      try { replace(x.file, x.after, x.before); } catch { failed.push(x.file); }
    }
    throw new Error(String(err) + " Backup: " + backup + (failed.length ? " Check: " + failed.join(", ") : ""));
  }
  return { mode: "applied", files, backup };
}

export async function perfectCommand([command, target, ...args]: string[]) {
  if (!target) throw new Error("Expected a class or a shared stash path");
  if (command === "--refill-shared") {
    const file = resolve(target);
    if (!/\.d2i$/i.test(file)) throw new Error("Expected shared .d2i");
    const before = existing(file), after = await refillShared(before);
    if (args[0] === "--out" && args.length === 2 && /\.d2i$/i.test(args[1])) {
      exclusive(resolve(args[1]), after);
      return { mode: "copy", output: resolve(args[1]) };
    }
    return commit([{file, before, after}], args);
  }
  const selected = profiles.filter(p => [p.hero, p.name].some(s => s.toLowerCase() === target.toLowerCase()));
  if (command === "--perfect" && target === "all") selected.push(...profiles);
  if (!selected.length) throw new Error("Unknown class: " + target);
  if (command === "--perfect") {
    if (args.length !== 2 || args[0] !== "--out" || !args[1]) throw new Error("Expected --out NEW_DIRECTORY");
    const output = resolve(args[1]);
    const generated = await Promise.all(selected.map(p => generatePerfect(p)));
    mkdirSync(output);
    for (const [index, p] of selected.entries()) {
      exclusive(join(output, p.name + ".d2s"), generated[index].save);
      exclusive(join(output, p.name + ".ctl"), generated[index].ctl);
    }
    return { mode: "generate", output, names: selected.map(p => p.name) };
  }
  if (command !== "--reset-class" || args[0] !== "--dir" || !args[1]) throw new Error("Expected --dir SAVE_DIRECTORY");
  const p = selected[0], base = join(resolve(args[1]), p.name);
  const file = base + ".d2s", pad = base + ".ctl", before = existing(file), input = existing(pad);
  inspectSave(before);
  if (before[24] !== profiles.indexOf(p) || before[248] !== 3 || (before[20] & 0x4c) ||
      before.subarray(299, 395).toString("latin1").split("\0")[0] !== p.name ||
      input.length !== 900 || input.readUInt32LE(0) !== 1) throw new Error("Unexpected character or controller format");
  const {save, ctl} = await generatePerfect(p, before.readUInt32LE(155));
  return commit([{file, before, after: save}, {file: pad, before: input, after: ctl}], args.slice(2));
}
