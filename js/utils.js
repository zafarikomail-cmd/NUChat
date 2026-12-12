// Small helpers used by every page. Needs js/state.js loaded first (in <head>).
const $ = id => document.getElementById(id);
const $$ = selector => document.querySelectorAll(selector);

function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function toast(text) {
  const node = el("div", "toast", text);
  node.setAttribute("role", "status");
  // An open window covers the page, so the message goes inside it.
  (document.fullscreenElement || document.querySelector("dialog[open]") || document.body).append(node);
  setTimeout(() => node.remove(), 2600);
}

// ---------- Icons (one simple outline style) ----------
const ICONS = {
  chats: "M4 5h16v11H9l-5 4z",
  explorer: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M16 8l-2 6-6 2 2-6z",
  groups: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
  plus: "M12 5v14M5 12h14",
  newchat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM12 7v6M9 10h6",
  back: "M15 5l-7 7 7 7",
  video: "M3 7h12v10H3zM15 11l6-4v10l-6-4",
  phone: "M5 4h4l2 5-3 2c1 2 3 4 5 5l2-3 5 2v4c-9 2-17-6-15-15",
  more: "M12 5v.1M12 12v.1M12 19v.1",
  smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M8 14c2 3 6 3 8 0M9 9v.1M15 9v.1",
  clip: "M19 11l-7 7a5 5 0 0 1-7-7l8-8a3 3 0 0 1 5 5l-8 8a1 1 0 0 1-2-2l7-7",
  send: "M4 4l17 8-17 8 3-8zM7 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3",
  close: "M18 6L6 18M6 6l12 12",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  copy: "M11 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  edit: "M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z",
  check: "M20 6L9 17l-5-5",
  checks: "M1 13l4 4L15 7M9 13l4 4L23 7",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6",
  lock: "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM7 11V7a5 5 0 0 1 10 0v4",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  eyeoff: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22",
  bell: "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42",
  moon: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  trash: "M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2",
  calendar: "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM16 2v4M8 2v4M3 10h18",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 16v-4M12 8h.01",
  hash: "M4 9h16M4 15h16M10 3L8 21M16 3l-2 18",
  book: "M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2zM22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z",
  idcard: "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 16c0-1.7 1.3-3 3-3s3 1.3 3 3M15 10h4M15 14h3",
  ban: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M4.93 4.93l14.14 14.14",
  chevron: "M9 5l7 7-7 7",
  alert: "M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01",
  key: "M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4",
  image: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M21 15l-5-5L5 21"
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
function renderIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach(node => { node.innerHTML = icon(node.dataset.icon); });
}
renderIcons();

// ---------- Avatars ----------
// photo: image URL, or "" for the default picture. online: show the green dot.
// There is no dot at all for people who are offline or who hide their status.
function avatarEl({ photo = "", online = false, size = "", group = false, label = "" } = {}) {
  const node = el("span", ["avatar", size, group && "group", online && "online"].filter(Boolean).join(" "));
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", (label || "Profile picture") + (online ? ", online" : ""));
  if (group) node.innerHTML = icon("groups");
  else node.style.backgroundImage = `url("${photo || DEFAULT_PHOTO}")`;
  return node;
}

// ---------- Dates, clipboard, dialogs ----------
function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return "";
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for pages opened as a file, or older browsers.
    const box = el("textarea");
    box.value = text;
    box.style.cssText = "position:fixed;opacity:0";
    document.body.append(box);
    box.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    box.remove();
    return ok;
  }
}

const openDialog = dialog => { if (!dialog.open) dialog.showModal(); };
// Clicking the dark area outside a dialog closes it.
document.addEventListener("click", event => {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement) || !dialog.open) return;
  const box = dialog.getBoundingClientRect();
  const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  if (outside) dialog.close();
});
// Any button with data-close closes the dialog it sits in.
document.addEventListener("click", event => {
  const closer = event.target.closest("[data-close]");
  if (closer) closer.closest("dialog")?.close();
});

// ---------- NUChat's own question box (used instead of the browser's) ----------
// Resolves to true for the main button, false for Cancel, Escape or a click outside.
function ask({ title, text = "", ok = "OK", symbol = "info", danger = false, cancel = "Cancel" }) {
  return new Promise(done => {
    const box = el("dialog", danger ? "modal ask danger-ask" : "modal ask");
    const badge = el("span", "ask-icon");
    badge.innerHTML = icon(symbol);
    const actions = el("div", "ask-actions");
    let answer = false;
    const button = (label, style, value) => {
      const b = el("button", style, label);
      b.type = "button";
      b.onclick = () => { answer = value; box.close(); };
      return b;
    };
    if (cancel) actions.append(button(cancel, "secondary", false));
    actions.append(button(ok, danger ? "danger" : "primary", true));
    box.append(badge, el("h2", "", title), el("p", "", text), actions);
    box.addEventListener("close", () => { box.remove(); done(answer); });
    document.body.append(box);
    box.showModal();
    actions.firstChild.focus(); // the safe choice first
  });
}

// ---------- New message pop-up and unread count ----------
function messagePopup({ name, text, photo = "", onOpen }) {
  let stack = $("popups");
  if (!stack) { stack = el("div"); stack.id = "popups"; stack.setAttribute("aria-live", "polite"); }
  (document.fullscreenElement || document.querySelector("dialog[open]") || document.body).append(stack);
  const card = el("div", "popup");
  const open = el("button", "popup-open"), close = el("button", "icon");
  open.type = close.type = "button";
  const words = el("span", "popup-words");
  words.append(el("b", "", name), el("span", "", text));
  open.append(avatarEl({ photo, size: "small", label: name }), words);
  open.onclick = () => { card.remove(); onOpen(); };
  close.innerHTML = icon("close");
  close.setAttribute("aria-label", "Close notification");
  close.onclick = () => card.remove();
  card.append(open, close);
  stack.append(card);
  while (stack.children.length > 3) stack.firstChild.remove();
  setTimeout(() => card.remove(), 7000);
}
const pageTitle = document.title;
// total: how many chats have unread messages. Shown on the Chats icon and the tab name.
function setUnreadTotal(total) {
  document.title = total ? `(${total}) ${pageTitle}` : pageTitle;
  const link = document.querySelector('#rail a[href="chat.html"]');
  if (!link) return;
  link.querySelector(".rail-badge")?.remove();
  if (total) link.append(el("span", "rail-badge", total > 99 ? "99+" : String(total)));
}
