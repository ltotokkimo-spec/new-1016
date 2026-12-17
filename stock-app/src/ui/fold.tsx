// 12/17 使用者：分頁太長、找資訊要一直翻 → 大部分方塊（.card 第一行是粗體標題的）都可以點標題收合／展開。
// 用 DOM 加上 data 屬性做（不改每個方塊的程式）：預設展開，收合狀態依標題記在手機裡；頁面上方有「全部收合／全部展開」。
import { useEffect, useState } from "preact/hooks";

const KEY = "fold:";
/** 標題文字去掉數字、日期、括號裡的變動內容，讓同一個方塊每天的 key 都一樣 */
export function foldKey(title: string): string {
  return title.replace(/[（(][^）)]*[）)]/g, "").replace(/[\d.,:/%+\-−～~・]/g, "").replace(/\s+/g, "").slice(0, 24);
}
function bold(el: Element): boolean {
  const w = Number(getComputedStyle(el).fontWeight);
  return w >= 700 && (el.textContent ?? "").trim().length > 0 && (el.textContent ?? "").length <= 80;
}
function headOf(card: Element): Element | null {
  const f = card.firstElementChild;
  if (!f || card.childElementCount < 2 || /^(DETAILS|BUTTON|A)$/.test(card.tagName) || card.getAttribute("role") === "button") return null; // 整張是按鈕的（例如推薦績效卡）不收合
  if (f.hasAttribute("data-fold-head")) return f; // 已經是我們加的標題
  if (f.getAttribute("role") === "button" || f.hasAttribute("aria-expanded")) return null; // 自己已經會收合的（例如族群卡）
  if (/^(B|STRONG|H2|H3)$/.test(f.tagName)) return f;
  if (f.tagName === "DIV") {
    const c = f.firstElementChild;
    if (c && /^(B|STRONG)$/.test(c.tagName)) return f; // 一列：粗體標題＋右邊小字或按鈕（按鈕照常可以按）
    if (!f.querySelector("button, a, input, select, textarea") && bold(f)) return f; // 整行粗體的標題
  }
  return null;
}
const read = (k: string) => { try { return localStorage.getItem(KEY + k) === "1"; } catch { return false; } };
const write = (k: string, on: boolean) => { try { if (on) localStorage.setItem(KEY + k, "1"); else localStorage.removeItem(KEY + k); } catch { /* 存不了就算了 */ } };

function setFold(card: HTMLElement, on: boolean) {
  if (on) card.setAttribute("data-folded", "1"); else card.removeAttribute("data-folded");
  const h = card.firstElementChild as HTMLElement | null;
  h?.setAttribute("aria-expanded", on ? "false" : "true");
}

/** 找出可以收合的方塊、套用記住的狀態；回傳目前可收合的數量 */
export function scanFolds(root: ParentNode): number {
  let n = 0;
  root.querySelectorAll<HTMLElement>(".card").forEach((card) => {
    const h = headOf(card);
    if (!h) { if (card.hasAttribute("data-fold")) { card.removeAttribute("data-fold"); card.removeAttribute("data-folded"); } return; }
    const k = foldKey((h as HTMLElement).innerText || h.textContent || "");
    if (!k) return;
    n++;
    if (card.getAttribute("data-fold") !== k) {
      card.setAttribute("data-fold", k);
      h.setAttribute("data-fold-head", "1");
      h.setAttribute("role", "button");
      h.setAttribute("tabindex", "0");
      setFold(card, read(k));
    }
  });
  return n;
}

/** 區塊標題（.section-title）：收合時把它下面到下一個區塊標題之前的內容藏起來 */
function scanSections(root: ParentNode): number {
  let n = 0;
  root.querySelectorAll<HTMLElement>(".section-title").forEach((t) => {
    if (t.tagName === "SUMMARY" || t.closest(".card, details")) return;
    const first = t.firstElementChild as HTMLElement | null;
    const k = "§" + foldKey((first ?? t).innerText || t.textContent || "");
    if (k.length < 2 || !t.nextElementSibling || t.nextElementSibling.classList.contains("section-title")) return;
    n++;
    if (t.getAttribute("data-sfold") !== k) { t.setAttribute("data-sfold", k); if (read(k)) t.setAttribute("data-sfolded", "1"); else t.removeAttribute("data-sfolded"); }
    const on = t.hasAttribute("data-sfolded");
    for (let x: Element | null = t.nextElementSibling; x && !x.classList.contains("section-title"); x = x.nextElementSibling) {
      if (on) x.setAttribute("data-fold-hide", "1"); else x.removeAttribute("data-fold-hide");
    }
  });
  return n;
}

/** 掛在 <main>：監看畫面變化、處理點標題收合 */
export function useFolds(main: { current: HTMLElement | null }): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    // 12/17 CI：掛載當下 <main> 可能還沒出現（先顯示免責聲明），所以監看整個 body、每次再找 <main>
    const root = () => main.current ?? document.querySelector("main");
    let raf = 0;
    const run = () => {
      raf = 0;
      const el = root();
      if (!el) return;
      ob.disconnect();
      try { setCount(scanFolds(el) + scanSections(el)); } catch (e) { console.warn("fold scan", e); }
      finally { ob.observe(document.body, { childList: true, subtree: true }); }
    };
    const ob = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(run); });
    ob.observe(document.body, { childList: true, subtree: true });
    run();
    const toggle = (e: Event) => {
      const el = root();
      const t = e.target as HTMLElement;
      if (!el || !el.contains(t)) return;
      if (t.closest("a, button, input, select, textarea, label, summary")) return;
      if (e.type === "keydown" && !["Enter", " "].includes((e as KeyboardEvent).key)) return;
      const st = t.closest<HTMLElement>(".section-title[data-sfold]");
      if (st) {
        const on = !st.hasAttribute("data-sfolded");
        if (on) st.setAttribute("data-sfolded", "1"); else st.removeAttribute("data-sfolded");
        write(st.getAttribute("data-sfold")!, on);
        scanSections(el);
        return;
      }
      const h = t.closest(".card[data-fold] > :first-child");
      const card = h?.parentElement;
      if (!card) return;
      e.preventDefault();
      const on = !card.hasAttribute("data-folded");
      setFold(card, on);
      write(card.getAttribute("data-fold")!, on);
    };
    document.addEventListener("click", toggle);
    document.addEventListener("keydown", toggle);
    return () => { ob.disconnect(); document.removeEventListener("click", toggle); document.removeEventListener("keydown", toggle); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return count;
}

/** 頁面上方「全部收合／全部展開」 */
export function FoldAll({ main, count }: { main: { current: HTMLElement | null }; count: number }) {
  if (count < 2) return null;
  const all = (on: boolean) => {
    const m = main.current;
    if (!m) return;
    m.querySelectorAll<HTMLElement>(".card[data-fold]").forEach((c) => { setFold(c, on); write(c.getAttribute("data-fold")!, on); });
    m.querySelectorAll<HTMLElement>(".section-title[data-sfold]").forEach((t) => { if (on) t.setAttribute("data-sfolded", "1"); else t.removeAttribute("data-sfolded"); write(t.getAttribute("data-sfold")!, on); });
    scanSections(m);
  };
  return (
    <div class="fold-all" data-testid="fold-all">
      <span class="muted">點方塊標題可收合／展開</span>
      <button class="linkbtn" onClick={() => all(true)} data-testid="fold-all-close">全部收合</button>
      <button class="linkbtn" onClick={() => all(false)} data-testid="fold-all-open">全部展開</button>
    </div>
  );
}
