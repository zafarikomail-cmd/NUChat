// Shows the contact (or group) info beside the chat on wide screens, reusing showDetails().
// The panel has a Close (X) button. The choice is remembered. The "i" button in the chat header
// opens and closes it. On narrower screens the same info opens as a pop-up (drawer) with its own X.
const wide = matchMedia("(min-width: 1200px)");
const showInDrawer = showDetails;
let infoClosed = store.get("info-closed") === "1";

function fillPanel() {
  const panel = $("info-panel");
  if (!active || !wide.matches || infoClosed) {
    panel.replaceChildren();
    document.body.classList.remove("info-on");
    $("info")?.setAttribute("aria-pressed", "false");
    return;
  }
  showInDrawer(); // builds the content in the drawer...
  $("details").close();
  const head = el("div", "dialog-head"), close = el("button", "icon");
  close.type = "button";
  close.setAttribute("aria-label", active.group ? "Close group info" : "Close contact info");
  close.innerHTML = icon("close");
  close.onclick = closeInfo;
  head.append(el("h2", "", active.group ? "Group info" : "Contact info"), close);
  panel.replaceChildren(head, ...$("details").querySelector(".dialog-body").childNodes); // ...then moves it here
  panel.querySelectorAll(".block").forEach(block => {
    block.querySelector(".block-title")?.addEventListener("click", () => block.classList.toggle("collapsed"));
  });
  document.body.classList.add("info-on");
  $("info")?.setAttribute("aria-pressed", "true");
}

function openInfo() {
  infoClosed = false;
  store.remove("info-closed");
  fillPanel();
}
function closeInfo() {
  infoClosed = true;
  store.set("info-closed", "1");
  fillPanel();
  $("info")?.focus();
}

showDetails = () => wide.matches ? fillPanel() : showInDrawer();
$("who").onclick = () => { if (wide.matches) openInfo(); else showInDrawer(); };
$("info").onclick = () => {
  if (!wide.matches) return showInDrawer();
  infoClosed ? openInfo() : closeInfo();
};
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && document.body.classList.contains("info-on") && !document.querySelector("dialog[open]")) closeInfo();
});
const openChatBase = openChat;
openChat = chat => { openChatBase(chat); fillPanel(); };
wide.addEventListener("change", fillPanel);
