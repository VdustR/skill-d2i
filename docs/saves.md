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

The item count is informational. The remainder is opaque and may itself be
invalid. A complete inventory editor needs a verified v105 codec, parent and
socket boundaries, free grid placement, collision checks, correct counts,
and preservation of corpses, mercenaries, golems and followers. Test against
multiple populated characters and independent in-game reloads before enabling
insertion. Shared stash files and online characters are outside this workflow.
