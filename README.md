# skill-d2i

暗黑破壞神 II 獄火重生的離線物品工具。可搜尋裝備與詞綴、解析符文組、生成與讀取單件或整批 .d2i，並提供實驗性的 v105 角色存檔檢查與力量修改副本。

The same Node CLI powers an Agent Skills bundle, the original Claude Code
plugin and ordinary terminal use. Natural-language interpretation belongs to
the host agent. The CLI accepts structured arguments and JSON.

## 八職離線母檔 · Perfect saves

[八職母檔、手把、單角重置與共用倉庫補給](docs/perfect.md)支援 v105 普通離線角色。生成指令 `node dist/d2i/scripts/d2i.cjs --perfect all --out new-heroes` 可在建置後離線使用。重置及補給預設只預覽，寫回須指定全新備份目錄。

### 通用小護符與共用倉庫

[驗證版本及實測範圍](docs/verification.md) · [GitHub Releases](https://github.com/VdustR/skill-d2i/releases)

~~~sh
node dist/d2i/scripts/d2i.cjs --god-charm --out GodCharm.d2i
node dist/d2i/scripts/d2i.cjs --new-shared --out ModernSharedStashSoftCoreV2.d2i
~~~

已有共用倉庫時請使用 `--refill-shared`。直接覆蓋會清空既有共用裝備及收藏紀錄。

## Quick start

Use Node.js 22+ with npm. Run from the repository root.

```sh
npm --prefix cli ci
npm --prefix cli run build
node dist/d2i/scripts/d2i.cjs --lookup Windforce
node dist/d2i/scripts/d2i.cjs --setup
node dist/d2i/scripts/d2i.cjs --file examples/windforce.json
```

The last command prints an absolute output path. Pass it to `--read`.
A prebuilt portable folder needs only Node.js. Run the following inside it.

```sh
node scripts/d2i.cjs --help
node scripts/d2i.cjs --data-status
node scripts/d2i.cjs --search --quality unique --query Windforce
node scripts/d2i.cjs --resolve-stats --quality runeword --id 155 --type shield
node scripts/d2i.cjs --lookup-skill blizzard
```

## Choose an entry point

| Host | Installation | Example |
| --- | --- | --- |
| Codex | Copy the entire built `dist/d2i` folder into the project's `.agents/skills/` | `$d2i 幫我做一把風之力，再讀回確認` |
| Claude Code | Build first, then run `claude --plugin-dir .` in the checkout | Use the plugin's d2i command or ask for a loadout |
| Other [Agent Skills](https://agentskills.io/specification) hosts | Put the complete `d2i/` directory under the host's skill search path | Ask the agent to use d2i |
| Shell or custom runner | Invoke the bundled CJS file via Node | Parse stdout JSON and check exit status |

Restart or refresh skill discovery after copying. The host needs permission to
run Node, read the selected inputs and create outputs. Network access is needed
only to download game data at runtime. Copying just SKILL.md omits the CLI.
No global npm installation, Claude environment variable, curl or tar is needed
to run the bundle. Host discovery and permissions vary. Only the portable CLI
workflow has been exercised here.

## Item workflow

1. Use `--lookup NAME` for a substring match in the local v105 constants.
2. Use `--search --quality unique --query NAME` to cross-check the cached game
   tables. A table update can introduce items the codec cannot serialize.
3. Supply one JSON object or an array with `--file PATH`. See the
   [ItemSpec guide](skills/d2r-items/SKILL.md), [loadouts](skills/d2r-loadout/SKILL.md)
   and [inspection guide](skills/d2r-read/SKILL.md).
4. Check the returned paths using `--read PATH`. The default raw format has
   no container. Use `--format d2` for JM plus a little-endian count.
   Per-item format wins. Outputs use fresh UUIDs in the system temp directory
   unless an explicit .d2i path is provided. Existing paths fail. Batches
   run sequentially and earlier outputs remain if a later item fails.

## Updating game tables

`--setup` installs a [pinned d2data revision](https://github.com/blizzhackers/d2data/commit/51e7826e67515f4a84583ebaa882339aeeb99758).
`--update-data` resolves master once and downloads the 13 required tables at
that SHA. Use `--data-status` to check local SHA-256 hashes, revision and path.
For reproducible rollback use `--setup --revision FULL_COMMIT_SHA`.
The new snapshot becomes active only after every table passes basic shape
checks. Old snapshots stay on disk. Legacy flat caches remain readable without
hash verification. Set `D2I_DATA_DIR` to isolate profiles or override
`~/.cache/game-d2i-skills/d2data`. The hashes detect local changes relative
to download time. They do not certify upstream content or patch compatibility.

Use `--import-data DIR` for offline setup from the 13 d2data JSON files in
a previously verified snapshot or a compatible json/ export. The CLI records a
local content hash. Raw game archives and TSV files need separate extraction
and conversion. Keep the codec constants aligned with the selected game edition.

## Migrating from 0.2

New items use @d2runewizard/d2s 2.0.136 and v105 constants. Read reports the
first successful codec. Standalone records have no reliable version header.
For known legacy files use `--convert old.d2i --from 99 --out new.d2i`.
Select `99-wide` only for legacy exports with 10-bit current durability.
The format (raw or JM) is preserved. Recheck unusual affixes and socket bonuses.

## Character saves

Read [the feasibility report](docs/saves.md) before using `--save`. Inspection
and strength preview leave the original untouched. Only an explicit `--out`
creates a separate .d2s file. Inventory insertion is experimental and copy-only. See [Perfect saves](docs/perfect.md) for the separate shared refill and class reset commands. The public template passed a byte-for-byte reversal test.
See the [verification record](docs/verification.md) for the tested build and results.

## Optional MCP server

From the source tree, build the CLI and run `npm --prefix mcp ci`. Configure
your MCP host with this stdio example, adjusting both absolute paths.

```json
{
  "mcpServers": {
    "d2i": {
      "command": "node",
      "args": ["C:/tools/skill-d2i/mcp/server.mjs"],
      "env": { "D2I_INPUT_DIR": "C:/D2R-offline-copies" }
    }
  }
}
```

The eight read-only tools are lookup, search, data_status, item, character,
stash, preview_insert and preview_strength. Pass filenames directly inside
the configured folder. File tools require this folder. CLI writes stay separate.
The portable ZIP contains only the skill and CLI. MCP requires the source ZIP.

## Development

```sh
npm --prefix cli run typecheck
npm --prefix cli test
npm --prefix cli run verify:live
npm --prefix mcp ci
npm --prefix mcp test
```

Tests use isolated temporary directories. The live check downloads pinned
tables and a public character fixture. See [architecture](docs/architecture.md)
for module boundaries, compatibility risks and release checks.

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY.md)
