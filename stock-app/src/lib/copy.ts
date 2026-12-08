// 複製文字到剪貼簿（先用 execCommand，不行再用 clipboard API）
export function copyText(text: string, done: (ok: boolean) => void) {
  const ta = document.createElement("textarea");
  ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* 改用 clipboard API */ }
  ta.remove();
  if (ok) { done(true); return; }
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
  else done(false);
}
