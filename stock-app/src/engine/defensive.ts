// 1/2 使用者：每天推播的候選股避開金融股、電信股和其他「不太會動」的防禦股；鋼鐵可以接受。
// 依產業與代號固定排除（不看漲跌幅），清單看得懂、也好調整。只用在候選股（App 候選清單、LINE 晨報、「我的實單」自動買賣），
// 評等、各觀察組與歷史回測都不受影響。
const SECTORS = new Set(["金融保險", "油電燃氣", "食品"]); // 食品：統一、大成這類民生必需
const CODES = new Set([
  "2412", "3045", "4904", // 電信：中華電、台灣大、遠傳（同產業的網通設備股不排除）
  "5871", "9941", "6592", "5880", // 租賃金融：中租、裕融、和潤；合庫金（產業沒分類到時保底）
  "2912", "5903", "5904", // 超商、藥妝通路：統一超、全家、寶雅
  "9917", "9925", // 保全：中保科、新保
]);
export const isDefensive = (x: { code: string; sector?: string }): boolean => CODES.has(x.code) || (!!x.sector && SECTORS.has(x.sector));

/** 防禦股當最後的備用（1/2 使用者看過回測後決定：先補觀望，最後才補防禦股）：一般的「買入」＋「觀望」加起來還不到 DEF_FILL.min 檔時，
 * 才從評為「買入」的防禦股挑分數最高的補，最多 DEF_FILL.max 檔；其他防禦股一律拿掉。補的放最後面，不會因為同產業最多 3 檔擠掉一般股票。 */
export const DEF_FILL = { min: 6, max: 3 } as const;
export function withDefFill<T extends { code: string; sector: string; rating: string; score: number; value?: number }>(scored: T[], cut = 0, perSector = 3): T[] {
  const main = scored.filter((x) => !isDefensive(x)), liquid = (x: T) => !(Number.isFinite(x.value) && (x.value as number) < cut);
  const per = new Map<string, number>();
  const take = (x: T) => { const n = per.get(x.sector) ?? 0; if (n >= perSector) return false; per.set(x.sector, n + 1); return true; };
  const have = main.filter((x) => (x.rating === "買入" || x.rating === "觀望") && liquid(x) && take(x)).length;
  const need = Math.min(DEF_FILL.max, DEF_FILL.min - have);
  if (need <= 0) return main;
  const add: T[] = [];
  for (const x of scored.filter((q) => isDefensive(q) && q.rating === "買入" && liquid(q)).sort((a, b) => b.score - a.score)) if (add.length < need && take(x)) add.push(x);
  return [...main, ...add];
}
