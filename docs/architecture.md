# Maintenance guide

## Execution

The host resolves intent and constructs specs. The CLI handles one operation
per process. Keep game data caches and derived maps scoped to that lifetime.
Run updates and queries in separate invocations.

| Module under cli/src | Responsibility |
| --- | --- |
| index, errors | Dispatch, JSON success on stdout and failure on stderr with nonzero exit. Help prints text. |
| constants-loader, lookup | Register the packaged item constants and find display names without network access |
| data-fetcher | Resolve immutable revision, fetch up to four tables concurrently, stage and activate a snapshot, parse on demand |
| search, prop-resolver | Filter game tables and convert properties, runes and sockets into stat values |
| generate, item-builder, d2i-writer | Validate common fields, index bases once per batch, apply defaults and overrides, serialize a fresh item |
| inspect | Detect JM or raw, retry wider durability on decode errors and calculate requirements |
| save | Read a narrow v105 character layout and patch only the strength field in a copy |
| codec | Strict item boundaries, v105 and legacy decoding, verified conversion |
| inventory | Independent list boundary checks, grid placement, raw extraction and insertion |
| mcp/server.mjs (outside cli/src) | Read-only stdio tools with per-call CLI isolation |

Version 0.3 uses @d2runewizard/d2s 2.0.136. The v105 character reader is
cross-checked against the player list and fixed-field parser. We avoid calling
the full character writer because unedited public samples changed during
serialization. See [save checks](saves.md) for the byte-preservation contract.
Treat third-party saves as untrusted. Use disposable local copies.

## Release checks

- Update PIN in data-fetcher only after reviewing the upstream diff. Record
  table changes and inspect representative unique, set and runeword results.
- Run typecheck, test and verify:live from the README. The CI matrix covers
  Node 22 and 24 on Windows and Linux with offline fixtures after npm ci.
- Build from a clean checkout. cli/build.mjs bundles the executable and
  copies guides into dist/d2i. Distribute that entire directory. Keep the
  Claude manifest and CLI version aligned. Do not include local caches or saves.
- Test from a different working directory. For a host-specific release, check
  discovery and tool permissions in that host. Test actual game loading only
  with expendable offline copies.
