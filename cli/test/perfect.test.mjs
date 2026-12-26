import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { read } from "@d2runewizard/d2s";
import { constants } from "@d2runewizard/d2s/lib/data/versions/105_constant_data.js";

const dir = mkdtempSync(join(tmpdir(), "perfect v105 "));
after(() => rmSync(dir, { recursive: true, force: true }));
const cli = fileURLToPath(new URL("../../dist/d2i/scripts/d2i.cjs", import.meta.url));
const file = n => readFileSync(join(dir, n));
function run(args, status = 0) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8", timeout: 30000,
    env: {...process.env, D2I_DATA_DIR: join(dir, "offline")} });
  assert.equal(r.status, status, r.stderr + r.stdout);
  return JSON.parse(status ? r.stderr : r.stdout);
}

test("eight classes from a clean directory with no cache", async () => {
  const args = ["--perfect", "all", "--out", "heroes"];
  const {names} = run(args);
  assert.equal(names.length, 8);
  assert.equal(readdirSync(join(dir, "heroes")).length, 16);
  run(args, 1);
  const ids = new Set();
  for (const [cl, name] of names.entries()) {
    const b = file("heroes/" + name + ".d2s");
    assert.equal(b[24], cl);
    const h = await read(Uint8Array.from(b), constants, {sortProperties:false});
    assert.equal(h.header.name, name);
    assert.equal(h.header.level, 99);
    assert.equal(h.header.progression, 15);
    assert.equal(h.merc_items.length, 3);
    assert.equal(h.items.length, 44);
    assert.equal((h.attributes.unused_stats || 0) + (h.attributes.unused_skill_points || 0), 0);
    assert.equal(h.items.filter(i => i.type === "rvl" && i.location_id === 2).length, 16);
    const bag = h.items.filter(i => i.alt_position_id === 1), stash = h.items.filter(i => i.alt_position_id === 5);
    assert.deepEqual(stash.map(i=>i.type).sort(), ["ibk","leg","rin","std","tbk"]);
    assert.equal(bag.find(i=>i.type==="tbk").quantity,20);
    assert.equal(bag.find(i=>i.type==="cm2").magic_attributes.find(m=>m.id===83).values[0],cl);
    const occupied = new Set();
    for (const i of [...bag, ...stash]) {
      const t = constants.other_items[i.type] || constants.weapon_items[i.type];
      for (let x=i.position_x; x<i.position_x+t.iw; x++) for(let y=i.position_y; y<i.position_y+t.ih; y++) {
        assert(x<10 && y<(i.alt_position_id===1?4:10));
        occupied.add([i.alt_position_id,x,y].join("/"));
      }
    }
    assert.equal(occupied.size,39);
    for (const i of [...h.items,...h.merc_items]) if(i.id) {
      assert(!ids.has(i.id)); ids.add(i.id);
    }
    const swap = [11,12].map(slot=>h.items.find(i=>i.equipped_id===slot));
    if (cl===4) assert(swap.every(i=>i.magic_prefix===489));
    else assert.deepEqual(swap.map(i=>i.runeword_id),[39,155]);
    if (!cl) assert.equal(h.items.find(i=>i.type==="ama").quantity,320);
    const ctl = file("heroes/" + name + ".ctl");
    for (const slot of [0,16]) {
      assert.equal(ctl[12+slot*28],1);
      assert.equal(ctl[12+(slot+4)*28],0);
      if (cl===6) for (const trap of [1,5]) assert.equal(ctl[12+(slot+trap)*28],0);
    }
    for (const shout of [17,18]) assert.equal(ctl[12+shout*28],0);
    assert.deepEqual([0,4,6,17,18].map(j=>ctl.readInt32LE(4+j*28)),[0,54,359,155,149]);
  }
});

test("scoped reset requires backup and retains pre-reset map seed", () => {
  run(["--perfect","Amazon","--out","one"]);
  const args = ["--reset-class","Amazon","--dir","one"];
  const save="one/AmazonPrefect.d2s", pad="one/AmazonPrefect.ctl";
  const original=file(save), controller=file(pad);
  writeFileSync(join(dir,"one/other.d2s"),"unrelated");
  assert.equal(run(args).mode,"preview");
  run([...args,"--apply"],1);
  run([...args,"--apply","--backup","one"],1);
  run(["--reset-class","all","--dir","one"],1);
  assert.deepEqual(file(save),original);
  assert.equal(run([...args,"--apply","--backup","backup"]).mode,"applied");
  assert.deepEqual(file("backup/AmazonPrefect.d2s"),original);
  assert.deepEqual(file("backup/AmazonPrefect.ctl"),controller);
  assert.equal(file(save).readUInt32LE(155),original.readUInt32LE(155));
  assert.equal(file("one/other.d2s").toString(),"unrelated");
  writeFileSync(join(dir,save),original.subarray(0,300));
  run(args,1);
  assert.equal(file(save).length,300);
});

test("shared stash CLI keeps source intact in copy mode, rejects damage and is idempotent", () => {
  const page = kind => {
    const b=Buffer.alloc(kind===2?148:68);
    [0xaa55aa55,2,105,0,b.length,kind].forEach((v,i)=>b.writeUInt32LE(v,4*i));
    if(kind===2){b.writeUInt32LE(0xc0eaedc0,64);b.writeUInt32LE(1,68);}
    else b.write("JM",64);
    return b;
  };
  const before=Buffer.concat([0,0,0,0,0,1,2].map(page));
  writeFileSync(join(dir,"shared.d2i"),before);
  const args=["--refill-shared","shared.d2i"];
  run([...args,"--out","full.d2i"]);
  assert.deepEqual(file("shared.d2i"),before);
  run([...args,"--out","full.d2i"],1);
  assert.equal(run([...args,"--apply","--backup","stash-backup"]).mode,"applied");
  assert.deepEqual(file("stash-backup/shared.d2i"),before);
  assert.deepEqual(file("shared.d2i"),file("full.d2i"));
  assert.equal(run([...args,"--apply","--backup","no-write"]).mode,"unchanged");
  assert(!readdirSync(dir).includes("no-write"));
  writeFileSync(join(dir,"shared.d2i"),before.subarray(0,200));
  run([...args,"--apply","--backup","invalid"],1);
  assert.equal(file("shared.d2i").length,200);
});

test("release defaults use a fresh universal charm and synthetic shared inventory", () => {
  const charm = ["--god-charm","--out","GodCharm.d2i"];
  const shared = ["--new-shared","--out","shared-new.d2i"];
  run(charm); run(shared);
  run(charm, 1); run(shared, 1);
  const [item] = run(["--read",charm[2]]).items;
  assert.equal(item.type,"cm1");
  assert.equal(item.level,1);
  assert.equal(item.magicPrefix + item.magicSuffix,0);
  assert.equal(item.magicAttributes.length,54);
  assert(!item.magicAttributes.some(m=>[83,92,94,97,107,188].includes(m.id)));
  const info = run(["--stash",shared[2]]);
  assert.deepEqual(info.counts,[0,0,0,0,0,91]);
  assert.equal(info.sharedGold,12500000);
  assert.equal(info.pages[5].items.reduce((n,i)=>n+i.materialCount,0),6797);
  assert(file(shared[2]).subarray(-78).every(x=>x===0));
  assert.equal(run(["--refill-shared",shared[2]]).files[0].changed,false);
  run(["--perfect","Amazon","--out","charm-test"]);
  const hero = "charm-test/AmazonPrefect.d2s";
  run(["--insert",hero,charm[2],"--out","with-charm.d2s"]);
  run(["--insert","with-charm.d2s",charm[2]],1);
});

test("optional teleport variants preserve the base charm", () => {
  for (const [mode,id,values] of [["skill",97,[54,1]],["charges",204,[1,54,255,255]]]) {
    const name = mode + ".d2i";
    run(["--god-charm","--out",name,"--teleport",mode]);
    const mods = run(["--read",name]).items[0].magicAttributes;
    assert.equal(mods.length,55);
    assert.deepEqual(mods.find(m=>m.id===id).values,values);
  }
  run(["--god-charm","--out","oops.d2i","--teleport","unknown"],1);
});
