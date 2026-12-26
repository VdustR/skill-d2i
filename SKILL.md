---
name: d2i
description: Generate, search and decode Diablo II Resurrected offline .d2i items and loadouts, inspect v105 .d2s characters and shared stashes, export items, preview inventory insertion or strength changes. 暗黑破壞神二離線裝備、配裝、八職完美母檔、單角重置與共用材料補滿。
---

# Offline Diablo II tools

Resolve paths from the directory containing this file. Use Node.js 22+ and
`node "<skill-dir>/scripts/d2i.cjs" --help`. In a source checkout use
`dist/d2i/scripts/d2i.cjs` after `npm --prefix cli ci` and `npm --prefix cli run build`.
Use absolute paths for inputs and outputs. CLI paths resolve against the caller's directory.

Read only the relevant guide below.
All CLI examples refer to the same executable.

- Search or generate one item — [items](skills/d2r-items/SKILL.md).
- Plan a loadout — [loadout](skills/d2r-loadout/SKILL.md), then use the item guide for specs.
- Inspect an item — [read](skills/d2r-read/SKILL.md).
- Inspect offline characters or stashes, extract items or insert a v105 item — [saves](docs/saves.md). Preview first. Write only a requested new copy. Use --convert for known legacy items. Read-only MCP tools cannot create copies.

- Generate a universal GodCharm (--god-charm), a fresh shared stash (--new-shared), or level 99 offline Prefect presets, reset one Prefect pair, or replenish shared materials and gold — [perfect saves](docs/perfect.md). Preview changes first. Only use --apply for a requested replacement, with D2R closed and a new backup path. These commands work without a data download.

Use `--data-status` before data-backed operations. Run `--setup` if missing.
Keep the active revision unless an update is requested. Use a fresh JSON spec
path and inspect generated files with `--read`. Report paths, warnings and failures.
A codec round trip alone cannot establish game compatibility.
