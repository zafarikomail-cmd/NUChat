// Chats and Groups pages.
const isGroups = document.body.dataset.page === "groups";
const contactIds = new Set(); // people you chat with. Their privacy "My contacts" rules apply to you.

const chats = isGroups ? GROUPS : [];
let active = null;

// What I am allowed to see of someone, using THEIR privacy settings.
function viewOf(person) {
  return publicView(person, contactIds.has(person.id) ? "contact" : "stranger");
}

function avatarFor(person, size = "") {
  if (person.group) return avatarEl({ group: true, size, label: person.name });
  const view = viewOf(person);
  return avatarEl({ photo: view.photo, online: view.dot, size, label: person.name });
}

const firstName = name => name.split(" ")[0];
const memberName = id => id === "me" ? "You" : "Member";

function statusLine(chat) {
  if (chat.group) return chat.members.map(id => id === "me" ? "You" : firstName(memberName(id))).join(", ");
  return viewOf(chat).status;
}

let showArchived = false;
// A deleted chat stays away until a newer message arrives.
const inList = c => !c.deleted || Date.parse(c.lastAt) > Date.parse(c.clearedAt);

function chatRow(chat) {
  const last = chat.messages.at(-1);
  const row = el("button", chat === active ? "row active" : "row");
  row.type = "button";
  const body = el("span", "body");
  const top = el("span", "line");
  top.append(el("b", "", chat.name), el("small", chat.unread || chat.markedUnread ? "time unread" : "time", last?.time || ""));
  const bottom = el("span", "line");
  const who = last ? (last.from ? last.from + ": " : last.mine ? "You: " : "") : "";
  bottom.append(el("small", "preview", last ? who + last.text : "No messages yet"));
  const marks = el("span", "marks");
  if (chat.muted) marks.append(el("small", "mark", "Muted"));
  if (chat.pinned) marks.append(el("small", "mark", "Pinned"));
  if (chat.unread || chat.markedUnread) marks.append(el("span", "badge", chat.unread ? String(chat.unread) : ""));
  bottom.append(marks);
  body.append(top, bottom);
  row.append(avatarFor(chat), body);
  row.onclick = () => openChat(chat);
  if (!chat.conv) return row; // only real chats have the menu

  const wrap = el("div", "chat-row");
  const more = el("button", "icon row-more");
  more.type = "button";
  more.innerHTML = icon("more");
  more.setAttribute("aria-label", "Options for " + chat.name);
  more.setAttribute("aria-haspopup", "menu");
  more.onclick = event => { event.stopPropagation(); openRowMenu(chat, more); };
  row.oncontextmenu = event => { event.preventDefault(); openRowMenu(chat, more); };
  wrap.append(row, more);
  return wrap;
}

function renderList() {
  closeRowMenu();
  const term = $("search").value.trim().toLowerCase();
  const all = chats.filter(inList);
  const archived = all.filter(c => c.archived);
  if (!archived.length) showArchived = false;
  // Searching looks through every chat, archived ones too.
  const list = all.filter(c => term ? c.name.toLowerCase().includes(term) : !!c.archived === showArchived);
  const nodes = list.map(chatRow);
  if (!term && archived.length) {
    const unread = archived.filter(c => c.unread || c.markedUnread).length;
    const toggle = el("button", "archive-row", showArchived ? "\u2190 Back to chats" : `Archived (${archived.length})${unread ? `, ${unread} unread` : ""}`);
    toggle.type = "button";
    toggle.onclick = () => { showArchived = !showArchived; renderList(); };
    nodes.unshift(toggle);
  }
  if (!list.length) nodes.push(el("p", "no-results", term ? "No chats match your search." : "No chats yet."));
  $("items").replaceChildren(...nodes);
  if (!isGroups) setUnreadTotal(all.filter(c => !c.archived && (c.unread || c.markedUnread)).length);
}

// ---------- The three-dot menu of one chat ----------
let rowMenu = null;
function closeRowMenu() {
  rowMenu?.remove();
  rowMenu = null;
}
function openRowMenu(chat, button) {
  closeRowMenu();
  closeMenus();
  const unread = chat.unread || chat.markedUnread;
  const items = [
    [unread ? "Mark as read" : "Mark as unread", () => unread ? markRead(chat) : markUnread(chat)],
    [chat.pinned ? "Unpin chat" : "Pin chat", () => setOption(chat, "pinned", "pinned", !chat.pinned)],
    [chat.muted ? "Unmute notifications" : "Mute notifications", () => setOption(chat, "muted", "muted", !chat.muted)],
    [chat.archived ? "Unarchive chat" : "Archive chat", () => setOption(chat, "archived", "archived", !chat.archived)],
    ["Clear chat", () => clearChat(chat, false)],
    ["Delete chat", () => clearChat(chat, true), "danger-text"],
    [`Block ${firstName(chat.name)}`, () => toggleBlock(chat), "danger-text"]
  ];
  const menu = el("div", "chat-menu");
  menu.setAttribute("role", "menu");
  menu.append(...items.map(([label, run, style]) => {
    const item = el("button", style || "", label);
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.onclick = () => { closeRowMenu(); run(); };
    return item;
  }));
  document.body.append(menu);
  const at = button.getBoundingClientRect();
  const below = at.bottom + menu.offsetHeight + 8 < innerHeight;
  menu.style.top = Math.max(8, below ? at.bottom : at.top - menu.offsetHeight) + "px";
  menu.style.left = Math.max(8, at.right - menu.offsetWidth) + "px";
  rowMenu = menu;
  menu.firstChild.focus();
}
document.addEventListener("click", event => { if (rowMenu && !rowMenu.contains(event.target)) closeRowMenu(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") closeRowMenu(); });
$("items").addEventListener("scroll", closeRowMenu);

function refreshHeader() {
  if (!active) return;
  const text = el("span", "grow");
  text.append(el("b", "", active.name), el("small", "", statusLine(active)));
  $("who").replaceChildren(avatarFor(active), text);
  if ($("block")) $("block").hidden = !!active.group; // groups cannot be blocked
}

function openChat(chat) {
  active = chat;
  chat.unread = 0;
  $("empty").hidden = true;
  $("room").hidden = false;
  document.body.classList.add("open");
  refreshHeader();
  renderMessages(chat);
  renderList();
}

// ---------- Details drawer ----------
function infoRow(iconName, label, value) {
  const row = el("div", "info-row");
  row.insertAdjacentHTML("afterbegin", icon(iconName));
  const text = el("div", "txt");
  text.append(el("span", "k", label), el("span", "v", value));
  row.append(text);
  return row;
}

function drawerShell(title) {
  const head = el("div", "dialog-head");
  const heading = el("h2", "", title);
  heading.id = "details-title";
  const close = el("button", "icon");
  close.type = "button";
  close.dataset.close = "";
  close.setAttribute("aria-label", "Close");
  close.innerHTML = icon("close");
  head.append(heading, close);
  const body = el("div", "dialog-body");
  $("details").replaceChildren(head, body);
  return body;
}

function showDetails() {
  const body = active.group ? drawerShell("Group info") : drawerShell("Contact info");
  const card = el("div", "who-card");
  card.append(avatarFor(active, "huge"), el("h2", "", active.name));

  if (active.group) {
    card.append(el("p", "status", `${active.members.length} members`));
    const list = el("div", "block");
    list.append(el("p", "block-title", "Members"));
    const members = el("div", "members");
    active.members.forEach(id => {
      const row = el("div", "member");
      const text = el("span", "grow");
      if (id === "me") {
        row.append(avatarEl({ photo: getPhoto(), label: "You" }));
        text.append(el("b", "", "You"));
      } else {
        row.append(avatarEl({ label: "Member" }));
        text.append(el("b", "", "Member"));
      }
      row.append(text);
      members.append(row);
    });
    list.append(members);
    body.append(card, list);
  } else {
    const view = viewOf(active);
    card.append(el("p", "status", view.status));
    const info = el("div", "block");
    info.append(el("p", "block-title", "About"));
    info.append(infoRow("book", "Department", active.dept));
    if (view.bio) info.append(infoRow("info", "Bio", view.bio));
    if (view.birthdate) info.append(infoRow("calendar", "Birthdate", formatDate(view.birthdate)));
    const idRow = infoRow("hash", "NUChat ID", active.id);
    const copy = el("button", "icon");
    copy.type = "button";
    copy.setAttribute("aria-label", "Copy NUChat ID");
    copy.innerHTML = icon("copy");
    copy.onclick = async () => toast(await copyText(active.id) ? "NUChat ID copied" : "Copy failed. Select the ID instead.");
    idRow.append(copy);
    info.append(idRow);
    const block = el("button", "secondary danger-text", `Block ${firstName(active.name)}`);
    block.type = "button";
    block.onclick = () => toggleBlock(active); // toggleBlock is in backend-chat.js
    body.append(card, info, block);
  }
  openDialog($("details"));
}

// ---------- Menus, emoji, attachments, composer ----------
const closeMenus = () => $$(".menu").forEach(menu => { menu.hidden = true; });
document.addEventListener("click", event => {
  const trigger = event.target.closest("[data-menu]");
  const menu = trigger && $(trigger.dataset.menu);
  const wasHidden = menu?.hidden;
  if (!event.target.closest("#emojis")) closeMenus();
  if (menu) menu.hidden = !wasHidden;
});
document.addEventListener("keydown", event => { if (event.key === "Escape") closeMenus(); });
$$("[data-demo]").forEach(b => { b.onclick = () => toast(b.dataset.demo); });
["😀", "😂", "😊", "😍", "👍", "🙏", "🎉", "❤️"].forEach(emoji => {
  const button = el("button", "", emoji);
  button.type = "button";
  button.onclick = () => { $("text").value += emoji; $("text").focus(); };
  $("emojis").append(button);
});
$("composer").onsubmit = event => {
  event.preventDefault();
  const text = $("text").value.trim();
  if (!text) return;
  addMessage(active, text);
  $("text").value = "";
  renderList();
};
$("search").oninput = renderList;
$("back").onclick = () => document.body.classList.remove("open");
$("who").onclick = $("info").onclick = showDetails;
if ($("block")) $("block").onclick = () => toggleBlock(active);

$("new").onclick = () => {
  if (!isGroups) return openFinder();
  toast("Creating groups is not available yet.");
};

// ---------- New chat: students are found ONLY by their exact 10-digit NUChat ID ----------
function openFinder() {
  $("finder-id").value = "";
  $("finder-error").textContent = "";
  $("finder-result").replaceChildren();
  $("finder-form").classList.remove("invalid");
  openDialog($("finder"));
  $("finder-id").focus();
}

function finderMessage(text) {
  $("finder-result").replaceChildren();
  $("finder-error").textContent = text;
  $("finder-form").classList.toggle("invalid", !!text);
}

if (!isGroups) $("finder-id").oninput = () => finderMessage("");
renderList();