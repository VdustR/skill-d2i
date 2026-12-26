# Offline character experiment

Use a backup outside the game and cloud sync folders. Close the game first.
The experimental command accepts only the tested v105 layout. The output is
a new file. Keep the original and the rest of the save directory together.

```sh
node scripts/d2i.cjs --save Hero.d2s
node scripts/d2i.cjs --save Hero.d2s --strength 123
node scripts/d2i.cjs --save Hero.d2s --strength 123 --out copy.d2s
```

Strength is the stored base attribute, excluding equipment. The accepted range
1–1023 is a storage bound. This tool does not enforce character rules or
rebalance available points. No in-game load test has been performed.

## Evidence and limits

The [public template](https://github.com/crabsmadethis/d2r-horadric-tools/blob/87a100deb92abe977265fa9b84c495f37abeb3c7/d2r_chargen/data/template.d2s)
is 935 bytes. Its magic bytes are 55 AA 55 AA and its original checksum is
0x09284a97. See the [format notes](https://github.com/crabsmadethis/d2r-horadric-tools/blob/87a100deb92abe977265fa9b84c495f37abeb3c7/docs/d2s_format.md).
The prototype checks version, length, rolling checksum with bytes 12–15 zeroed,
Woo!, WS and gf at offsets 403, 701 and 833, the stat list, level at 0x1b,
the skills marker and the first JM list header. Unknown stat widths fail closed.
The checksum is a rotated 32-bit sum with byte addition. The writer changes only
the existing strength bits and checksum, then parses the copy before exclusive creation.

## Inspect and copy equipment

Run inside the portable d2i folder. From a source checkout use
`node dist/d2i/scripts/d2i.cjs`. Use fresh paths for every output.
Standalone items and shared stashes both use .d2i but have different layouts.

```sh
node scripts/d2i.cjs --inventory Hero.d2s
node scripts/d2i.cjs --stash Shared.d2i
node scripts/d2i.cjs --extract Shared.d2i 0 0 --out charm.d2i
node scripts/d2i.cjs --read charm.d2i
node scripts/d2i.cjs --insert Hero.d2s charm.d2i
node scripts/d2i.cjs --insert Hero.d2s charm.d2i --out copy-with-charm.d2s
node scripts/d2i.cjs --inventory copy-with-charm.d2s
node scripts/d2i.cjs --extract Hero.d2s hero 0 --out first-item.d2i
```

Indices start at zero in the returned arrays. Extraction copies one parent
record with its socket children. Originals remain in place, so loading both
copies can create duplicate IDs across saves. Material pages cannot be
exported. Inspection reads the six item sectors of v105 saves. The [separate refill command](perfect.md) also checks the Chronicle and preserves ordinary items.

Use `--insert` without `--out` first. It expects one v105 non-simple item
with an ID. For known old items use `--convert old.d2i --from 99 --out new.d2i`.
The insert operation targets a 10 by 4 backpack and leaves equipment slots
alone. It rejects ears, shared stack records, duplicate IDs in parsed items,
unknown dimensions and insufficient space. It cannot check another character,
the shared stash, unique-charm limits or game legality.

The reader checks the JM header after the parent list and compares
the item IDs and codes with the full character decoder. A fresh level-one
template may fail the full decoder. In this case only limited --save operations
are available. No fallback rewrites the character through a full serializer.

The new record has its location bits 35–52 set for the selected rectangle.
The only changes to existing bytes are file size, checksum and parent count.
The integration test removes the inserted record, restores those fields
and compares every byte to the original. It also checks source preservation,
duplicate rejection and recovery of the inserted item. Fixtures are pinned
to [d2r-saver](https://github.com/TrayHard/d2r-saver/tree/44a40daa4c1c4a70dd762e5beb2f0c8d03477f50/test/fixtures).
See the [verification record](verification.md) for the tested build and results.
