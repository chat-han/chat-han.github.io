(() => {
  const KEY = "hanAgeAttestation13Plus_v1";
  try {
    if (sessionStorage.getItem(KEY) === "yes") return;
  } catch {}

  const style = document.createElement("style");
  style.textContent = `
    .han-age-gate{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:20px;background:rgba(5,7,13,.88);backdrop-filter:blur(16px);font:15px/1.5 system-ui,sans-serif;color:#f7f8ff}
    .han-age-card{width:min(440px,100%);padding:26px;border:1px solid #ffffff26;border-radius:20px;background:#151827;box-shadow:0 24px 80px #0009}
    .han-age-card h1{margin:0 0 10px;font-size:24px;line-height:1.2}.han-age-card p{margin:0 0 18px;color:#c4c9dc}
    .han-age-check{display:flex;align-items:flex-start;gap:11px;margin:20px 0;padding:13px;border:1px solid #ffffff20;border-radius:12px;background:#ffffff08;font-weight:650}
    .han-age-check input{width:19px;height:19px;flex:none;margin:1px 0 0;accent-color:#aebcff}
    .han-age-continue{width:100%;border:0;border-radius:11px;padding:12px;background:#dce2ff;color:#131522;font:700 14px system-ui,sans-serif;cursor:pointer}
    .han-age-continue:disabled{opacity:.45;cursor:not-allowed}.han-age-message{min-height:24px;margin-top:12px!important;color:#ffd0ca!important;font-size:13px}
  `;
  (document.head || document.documentElement).append(style);

  const mount = () => {
    if (!document.body || document.querySelector(".han-age-gate")) return;
    const overlay = document.createElement("div");
    overlay.className = "han-age-gate";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "han-age-title");
    const card = document.createElement("section");
    card.className = "han-age-card";
    const title = document.createElement("h1");
    title.id = "han-age-title";
    title.textContent = "Before you continue";
    const copy = document.createElement("p");
    copy.textContent = "Han is currently available to people who are at least 13 years old. You must be 13 or older to continue.";
    const label = document.createElement("label");
    label.className = "han-age-check";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const labelText = document.createElement("span");
    labelText.textContent = "I confirm that I am 13 years old or older.";
    label.append(checkbox, labelText);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "han-age-continue";
    button.textContent = "Continue to Han";
    button.disabled = true;
    const message = document.createElement("p");
    message.className = "han-age-message";
    message.setAttribute("aria-live", "polite");
    checkbox.addEventListener("change", () => { button.disabled = !checkbox.checked; message.textContent = ""; });
    button.addEventListener("click", () => {
      if (!checkbox.checked) return;
      try { sessionStorage.setItem(KEY, "yes"); } catch {}
      overlay.remove();
    });
    card.append(title, copy, label, button, message);
    overlay.append(card);
    document.body.append(overlay);
    checkbox.focus();
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
  else mount();
})();

