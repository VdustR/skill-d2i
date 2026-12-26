# 八職 Prefect 母檔與補給

適用於 D2R v105 術士資料片離線普通模式。八職採超規格 PvE 刷寶配裝，能力、技能點數與裝備屬性超出正常遊戲範圍。

## 已有 Prefect 角色

只修正手把請下載 Controller-Fix.zip，關閉遊戲，先備份再替換需要的同名 .ctl。這會覆寫自訂手把配置。保留 .d2s 和共用倉庫即可延續進度。

## 產生八職或單一職業

需要 Node.js 22 以上。在可攜版 d2i 目錄執行下列命令。原始碼專案請先執行 npm --prefix cli ci 及 npm --prefix cli run build，再切換到 dist/d2i。這些功能不需要下載資料庫。

~~~sh
node scripts/d2i.cjs --perfect all --out new-heroes
node scripts/d2i.cjs --perfect Amazon --out new-amazon
~~~

輸出目錄必須尚未存在。每職包含角色 .d2s 及手把 .ctl。每次產生新物品 ID 與地圖種子。支援下列完整英文職業名或角色名，大小寫不限。

| 職業 | 角色 | RT 主攻 | X | B | Y |
|---|---|---|---|---|---|
| Amazon | AmazonPrefect | Lightning Fury | Charged Strike | Lightning Strike | Decoy |
| Sorceress | SorcPrefect | Nova | Static Field | Chain Lightning | Frozen Orb |
| Necromancer | NecroPrefect | Poison Nova | Corpse Explosion | Lower Resist | Amplify Damage |
| Paladin | PaladinPrefect | Blessed Hammer | Concentration | Holy Shield | Redemption |
| Barbarian | BarbPrefect | Whirlwind | Berserk | Find Item | Frenzy |
| Druid | DruidPrefect | Tornado | Hurricane | Cyclone Armor | Twister |
| Assassin | AssassinPrefect | Lightning Sentry | Death Sentry | Fire Blast | Mind Blast |
| Warlock | WarlockPrefect | Apocalypse | Flame Wave | Ring of Fire | Abyss |

手把 A 普攻與互動，RB 傳送，LT＋A 回城。要使用副武器獨立快捷鍵，請開啟遊戲的手把切換武器獨立綁定選項。切至副手後依序按 X 戰鬥指令、B 戰鬥命令再切回主手。野蠻人副手為雙戰吼劍，其餘七職為戰爭召喚與精神。工具不會更改全域設定。

每職隨身帶滿本回城書、方塊及九枚護符。個人倉庫保留地獄牛腿、另一本回城書、鑑定書、英雄旗幟和備用喬丹之石。終局材料統一放在共用材料頁。另有 16 瓶全效回復藥水、專職傭兵、三難度任務與傳送點。地圖探索紀錄獨立於傳送點。

## GodCharm 與新倉庫

~~~sh
node scripts/d2i.cjs --god-charm --out GodCharm.d2i
node scripts/d2i.cjs --god-charm --out GodCharmTeleport.d2i --teleport skill
node scripts/d2i.cjs --god-charm --out GodCharmCharges.d2i --teleport charges
node scripts/d2i.cjs --insert Hero.d2s GodCharm.d2i
node scripts/d2i.cjs --insert Hero.d2s GodCharm.d2i --out copy.d2s
node scripts/d2i.cjs --new-shared --out ModernSharedStashSoftCoreV2.d2i
~~~

GodCharm.d2i 是單格通用小護符物品檔，請勿把它當成共用倉庫。使用上面的插入指令先預覽、再輸出副本。遊戲關閉且原檔已備份後，用副本替換原角色檔並維持原檔名。每次產生都有新 ID，同一件物品請勿重複匯入。護符採 54 組屬性，移除附帶等級需求的傳送。八職母檔本身已有傳送來源，未額外放入此護符。

三種護符請擇一。預設款適合低等角色。skill 版提供傳送 +1，會提高使用等級要求。charges 是實驗性選項，寫入 255 次等級 1 傳送聚氣，次數有限，不保證能在等級 1 施放。傳送需在遊戲中綁定。

新倉庫從零建立五個空白裝備頁、滿額材料與金幣，收藏紀錄為空白。若已經有共用倉庫，請改用本文末的補給命令。詳見[驗證紀錄](verification.md)。

## 單角重置

請先關閉遊戲及會改寫存檔的同步程式。用實際路徑替換範例中的 SAVE_DIR 和備份目錄。僅指定要重置的角色。預覽不寫入任何檔案。

~~~sh
node scripts/d2i.cjs --reset-class Sorceress --dir SAVE_DIR
node scripts/d2i.cjs --reset-class Sorceress --dir SAVE_DIR --apply --backup before-sorc
~~~

這會用新生成的母檔替換指定 Prefect 的整套角色、個人倉庫、傭兵與手把設定，會失去該角色後來撿到的物品。保留原地圖種子，不動 .key、地圖檔、其他角色與共用倉庫。角色名與職業必須符合表格，且 .d2s 與 .ctl 均需存在。不支援一次重置全部職業。要保留自訂戰利品，先移到共用倉庫。

## 只補共用材料與金幣

~~~sh
node scripts/d2i.cjs --refill-shared ModernSharedStashSoftCoreV2.d2i
node scripts/d2i.cjs --refill-shared ModernSharedStashSoftCoreV2.d2i --out replenished.d2i
node scripts/d2i.cjs --refill-shared ModernSharedStashSoftCoreV2.d2i --apply --backup before-refill
~~~

第二行只建立新副本，第三行會直接補給。現有數量高於目標時會保留。五頁共用金幣各補至 250 萬，普通頁物品與收藏紀錄原樣保留。33 種符文、7 種完美寶石及骷髏、23 種其他材料各補至 99，其餘 28 種寶石及骷髏各補至 20。重複補滿若無變化就不寫入。格式不符、重複堆疊或無法無損編解碼時中止。

兩項寫回操作都需要新的備份目錄，先備份再逐檔替換。遇到寫入錯誤會嘗試回復。若遇斷電或同步衝突，請關閉遊戲，從備份目錄複製原檔覆蓋同名檔案。Windows 額外檢查 D2R.exe，其他平台須自行確認遊戲已關閉。

## 維護

cli/src/prefect.json 依職業 ID 排列，gear 依裝備欄 1–10 排列，merc 依 1、3、4 排列。mods 每列首碼為屬性 ID，其餘為參數。perfect.ts 組裝 v105 標頭、任務與手把資料。perfect-loadout.ts 設定副武器、消耗品與人形一般施法和打擊恢復目標。不同武器、變身與特殊技能可能有獨立動畫。refill.ts 只處理已支援的現代普通模式格式。遊戲改版後先比對結構與跑測試，勿僅更改版本號。
