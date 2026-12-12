// Chats and Groups pages. Demo only: nothing is sent, and messages reset when you reload.
const isGroups = document.body.dataset.page === "groups";
const contactIds = new Set(DEFAULT_CONTACT_IDS); // people you chat with. Their privacy "My contacts" rules apply to you.

const chats = isGroups ? GROUPS : [];
let active = null;

// What I am allowed to see of someone, using THEIR privacy settings.
// Blocked people show no picture-dot and no status.
function viewOf(person) {
  const view = publicView(person, contactIds.has(person.id) ? "contact" : "stranger");
  return isBlocked(person.id) ? { ...view, dot: false, status: "" } : view;
}

function avatarFor(person, size = "") {
  if (person.group) return avatarEl({ group: true, size, label: person.name });
  const view = viewOf(person);
  return avatarEl({ photo: view.photo, online: view.dot, size, label: person.name });
}

const firstName = name => name.split(" ")[0];
const memberName = id => id === "me" ? "You" : studentById(id)?.name || "Member";

function statusLine(chat) {
  if (chat.group) return chat.members.map(id => id === "me" ? "You" : firstName(memberName(id))).join(", ");
  return viewOf(chat).status;
}

function renderList() {
  const term = $("search").value.trim().toLowerCase();
  const shown = chats.filter(c => c.name.toLowerCase().includes(term));
  if (!shown.length) {
    $("items").replaceChildren(el("p", "no-results", term ? "No chats match your search." : "No chats yet."));
    return;
  }
  $("items").replaceChildren(...shown.map(chat => {
    const last = chat.messages.at(-1);
    const row = el("button", chat === active ? "row active" : "row");
    row.type = "button";
    const body = el("span", "body");
    const top = el("span", "line");
    top.append(el("b", "", chat.name), el("small", chat.unread ? "time unread" : "time", last?.time || ""));
    const bottom = el("span", "line");
    const who = last ? (last.from ? last.from + ": " : last.mine ? "You: " : "") : "";
    bottom.append(el("small", "preview", last ? who + last.text : "No messages yet"));
    if (chat.unread) bottom.append(el("span", "badge", String(chat.unread)));
    body.append(top, bottom);
    row.append(avatarFor(chat), body);
    row.onclick = () => openChat(chat);
    return row;
  }));
}

function refreshHeader() {
  if (!active) return;
  const text = el("span", "grow");
  text.append(el("b", "", active.name), el("small", "", statusLine(active)));
  $("who").replaceChildren(avatarFor(active), text);
  const blocked = !active.group && isBlocked(active.id);
  $("composer").hidden = blocked;
  $("blockbar").hidden = !blocked;
  if (blocked) $("blockbar").firstElementChild.textContent = `You blocked ${active.name}.`;
  if ($("block")) $("block").textContent = blocked ? "Unblock" : "Block";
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

function toggleBlock(person) {
  const now = !isBlocked(person.id);
  setBlocked(person.id, now);
  toast(now ? `${person.name} is blocked.` : `${person.name} is unblocked.`);
  refreshHeader();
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
        const student = studentById(id);
        row.append(avatarFor(student));
        text.append(el("b", "", student.name), el("small", "", viewOf(student).status));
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
    const block = el("button", "secondary danger-text", isBlocked(active.id) ? `Unblock ${firstName(active.name)}` : `Block ${firstName(active.name)}`);
    block.type = "button";
    block.onclick = () => { toggleBlock(active); showDetails(); };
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
$$("[data-pick]").forEach(b => { b.onclick = () => { $("file").accept = b.dataset.pick; $("file").click(); }; });
$("file").onchange = () => {
  if ($("file").files[0]) addMessage(active, "📎 " + $("file").files[0].name);
  $("file").value = "";
  renderList();
};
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
$("clear").onclick = () => { active.messages = []; renderMessages(active); renderList(); };
if ($("block")) $("block").onclick = () => toggleBlock(active);
if ($("unblock")) $("unblock").onclick = () => toggleBlock(active);

$("new").onclick = () => {
  if (!isGroups) return openFinder();
  const name = prompt("Group name (demo)")?.trim();
  if (!name) return;
  const chat = { name, group: true, members: ["me"], messages: [] };
  chats.unshift(chat);
  openChat(chat);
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

function showFound(student) {
  const view = viewOf(student);
  const isContact = contactIds.has(student.id);
  const card = el("div", "found");
  card.append(avatarFor(student, "big"), el("h3", "", student.name), el("p", "", student.dept));
  if (view.status) card.append(el("p", "muted", view.status));
  if (view.bio) card.append(el("p", "", view.bio));
  if (view.birthdate) card.append(el("p", "muted", "Birthdate: " + formatDate(view.birthdate)));
  card.append(el("p", "muted", isContact ? "Already in your chats." : "Showing only what this student shares with people who are not their contacts."));
  const actions = el("div", "actions");
  if (isBlocked(student.id)) {
    card.append(el("p", "muted", "You blocked this student."));
    const unblock = el("button", "secondary", "Unblock");
    unblock.type = "button";
    unblock.onclick = () => { setBlocked(student.id, false); toast(`${student.name} is unblocked.`); showFound(student); };
    actions.append(unblock);
  } else {
    const message = el("button", "primary", "Message");
    message.type = "button";
    message.onclick = () => {
      let chat = chats.find(c => c.id === student.id);
      if (!chat) {
        contactIds.add(student.id);
        chats.unshift(chat = { ...student, messages: [] });
      }
      $("finder").close();
      openChat(chat);
    };
    actions.append(message);
  }
  card.append(actions);
  $("finder-result").replaceChildren(card);
}

if (!isGroups) {
  $("finder-form").onsubmit = event => {
    event.preventDefault();
    const raw = $("finder-id").value.trim();
    if (!raw) return finderMessage("Enter a 10-digit NUChat ID.");
    if (!/^[0-9 ]+$/.test(raw)) return finderMessage("A NUChat ID has digits only. Names, emails and student IDs cannot be used.");
    const id = raw.replace(/ /g, "");
    if (id.length !== 10) return finderMessage("A NUChat ID has exactly 10 digits.");
    if (id === getProfile().id) return finderMessage("That is your own NUChat ID.");
    const student = studentById(id);
    if (!student) return finderMessage("No student has that NUChat ID.");
    finderMessage("");
    showFound(student);
  };
  $("finder-id").oninput = () => finderMessage("");
}
renderList();
