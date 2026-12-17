// Themed pop-ups for the live pages, in place of the browser's confirm / prompt / alert.
// They use <dialog>.showModal(), so they also appear above the full-screen presenter view.
//   await askConfirm("Final answer B?", { title: "Lock it in", ok: "Lock B" })  -> true / false
//   await askText("The expert's tip", { placeholder: "…" })                     -> string, or null when cancelled
//   await showNotice("Something went wrong", { title: "Oops" })
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const CSS = `
.acl-dlg{border:0;padding:0;background:transparent;max-width:min(440px,calc(100vw - 32px));width:100%;color:#fff;overflow:visible}
.acl-dlg::backdrop{background:rgba(4,8,40,.62);backdrop-filter:blur(3px)}
.acl-dlg[open]{animation:acl-dlg-in .18s ease-out}
@keyframes acl-dlg-in{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:none}}
.acl-dlg-box{position:relative;padding:26px 22px 18px;border-radius:20px;border:2px solid #e8c25a;
  background:radial-gradient(120% 90% at 50% 0%,#2a3fb8 0%,#14207a 55%,#0b1250 100%);
  box-shadow:0 0 0 4px rgba(232,194,90,.18),0 24px 60px rgba(0,0,0,.5);font-family:inherit;text-align:center}
.acl-dlg-icon{position:absolute;top:-26px;left:50%;transform:translateX(-50%);width:52px;height:52px;border-radius:50%;
  display:grid;place-items:center;font-size:1.55rem;background:radial-gradient(circle at 35% 30%,#fff3b0,#f5c542 45%,#b9800f);
  border:2px solid #8a5d08;box-shadow:0 6px 16px rgba(0,0,0,.35)}
.acl-dlg-title{margin:10px 0 6px;font-size:1.2rem;font-weight:900;letter-spacing:.02em;color:#f5c542}
.acl-dlg-text{margin:0 0 16px;font-size:1rem;line-height:1.45;color:#e9edff;white-space:pre-line}
.acl-dlg-input{width:100%;box-sizing:border-box;margin:0 0 16px;padding:10px 12px;border-radius:12px;border:1.5px solid #e8c25a;
  background:#0b1250;color:#fff;font:inherit;font-size:.95rem;resize:vertical;min-height:72px}
.acl-dlg-input:focus{outline:2px solid #f5c542;outline-offset:1px}
.acl-dlg-actions{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.acl-dlg-actions button{min-width:120px;min-height:44px;padding:8px 18px;border-radius:999px;font:inherit;font-weight:900;font-size:.95rem;cursor:pointer;transition:transform .1s,filter .1s}
.acl-dlg-actions button:hover{transform:translateY(-1px);filter:brightness(1.08)}
.acl-dlg-actions button:focus-visible{outline:3px solid #fff;outline-offset:2px}
.acl-dlg-ok{border:2px solid #8a5d08;background:linear-gradient(#ffe08a,#f5c542 55%,#d99a14);color:#2b1c00}
.acl-dlg-ok.is-danger{border-color:#7d1620;background:linear-gradient(#ff8a8a,#e04848 55%,#b3262f);color:#fff}
.acl-dlg-cancel{border:2px solid rgba(255,255,255,.55);background:transparent;color:#fff}
@media (prefers-reduced-motion:reduce){.acl-dlg[open]{animation:none}.acl-dlg-actions button{transition:none}}
`;
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = CSS;
  document.head.appendChild(s);
}

function open({ title = "", text = "", icon = "❔", ok = "OK", cancel = "Cancel", danger = false, input = null, theme = "" }) {
  style();
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "acl-dlg" + (theme ? " acl-dlg-" + theme.replace(/[^a-z0-9-]/gi, "") : "");
    d.innerHTML = `<form method="dialog" class="acl-dlg-box">
      <div class="acl-dlg-icon" aria-hidden="true">${esc(icon)}</div>
      ${title ? `<h2 class="acl-dlg-title">${esc(title)}</h2>` : ""}
      ${text ? `<p class="acl-dlg-text">${esc(text)}</p>` : ""}
      ${input ? `<textarea class="acl-dlg-input" rows="3" maxlength="${input.max || 280}" placeholder="${esc(input.placeholder || "")}">${esc(input.value || "")}</textarea>` : ""}
      <div class="acl-dlg-actions">
        ${cancel ? `<button type="button" class="acl-dlg-cancel" value="cancel">${esc(cancel)}</button>` : ""}
        <button type="submit" class="acl-dlg-ok ${danger ? "is-danger" : ""}" value="ok">${esc(ok)}</button>
      </div></form>`;
    // Inside the full-screen element when there is one, so it is never hidden behind it.
    (document.fullscreenElement || document.body).appendChild(d);
    const box = d.querySelector("textarea");
    let result = null;
    const finish = (value) => { result = value; d.close(); };
    d.querySelector(".acl-dlg-cancel")?.addEventListener("click", () => finish(false));
    d.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); e.stopPropagation(); finish(true); });
    // Keep the pop-up's clicks and typing away from the page's own handlers (it may sit inside the console).
    ["click", "input", "keydown"].forEach((type) => d.addEventListener(type, (e) => e.stopPropagation()));
    box?.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(true); } });
    d.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); }); // Esc
    d.addEventListener("click", (e) => { if (e.target === d) finish(false); }); // click outside
    d.addEventListener("close", () => {
      d.remove();
      if (input) resolve(result ? box.value : null);
      else resolve(!!result);
    });
    d.showModal();
    (box || d.querySelector(".acl-dlg-ok")).focus();
  });
}

export const askConfirm = (text, opts = {}) => open({ text, ...opts });
export const askText = (text, opts = {}) => open({ text, icon: "✎", ok: "Send", ...opts, input: { placeholder: opts.placeholder, value: opts.value, max: opts.max } });
export const showNotice = (text, opts = {}) => open({ text, icon: "ℹ", cancel: "", ...opts });
