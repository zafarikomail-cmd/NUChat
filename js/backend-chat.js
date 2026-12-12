// Real one-to-one chats: find by NUChat ID, load, send and receive.
//
// How the list stays fast and never shows a chat twice:
//  1. The last known list is drawn at once from a copy saved in this browser ("chatcache").
//  2. loadChats() then refreshes quietly. Only ONE refresh runs at a time; other callers reuse it.
//  3. Every chat is added through claim(), in one step with no await in the middle, by
//     conversation id AND by NUChat ID. So one person can never get two chats.
//  4. The list uses the preview from my_chats. The full history of a chat loads only when it is opened.
//  5. Pictures: one batch of signed URLs, reused for 15 minutes.
let myUid = null;
const clock = iso => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const asMessage = row => ({ key: row.id, text: row.body, time: clock(row.created_at), at: row.created_at, mine: row.sender_id === myUid });
const shown = conv => chats.find(c => c.conv === conv);
const PHOTO_FRESH = 15 * 60 * 1000, PHOTO_VALID = 24 * 60 * 60; // reuse for 15 min; link valid 24 h
const sig = c => c ? [c.name, c.photo, c.lastAt, c.messages.at(-1)?.key, c.messages.length,
  c.pinned, c.muted, c.archived, c.deleted, c.markedUnread, c.unread].join("|") : "";

// ---------- Local copy of the list ----------
let cacheTimer = null;
function writeCache() {
  store.setJSON("chatcache", chats.filter(c => c.conv).map(c => ({
    conv: c.conv, uid: c.uid, id: c.id, name: c.name, dept: c.dept, batch: c.batch,
    photo: c.photo || "", photoAt: c.photoAt || 0, lastAt: c.lastAt || "", unread: c.unread || 0,
    pinned: c.pinned, muted: c.muted, archived: c.archived, deleted: c.deleted, markedUnread: c.markedUnread, clearedAt: c.clearedAt || "",
    last: [...c.messages].reverse().find(m => !m.sending) || null
  })));
}
const cacheSoon = () => { clearTimeout(cacheTimer); cacheTimer = setTimeout(writeCache, 300); };
addEventListener("pagehide", writeCache);

// Close the open chat (used when a chat disappears because of a block).
function leaveChat() {
  active = null;
  $("room").hidden = true;
  $("empty").hidden = false;
  document.body.classList.remove("open");
  if ($("details").open) $("details").close();
  if (typeof fillPanel === "function") fillPanel();
}

// Block: the server stops messages both ways and hides both people's details from each other.
async function toggleBlock(person) {
  if (!person.uid) return ask({ title: "Not blocked", text: "This chat is not fully loaded. Refresh the page and try again.", symbol: "alert", cancel: "" });
  if (!await ask({ title: `Block ${person.name}?`, text: "You will not be able to message each other, and neither of you will see the other's details. You can unblock later in Settings > Security.", ok: "Block", symbol: "ban", danger: true })) return;
  const { error } = await db.rpc("block_user", { target: person.uid });
  if (error) return ask({ title: "Not blocked", text: error.message, symbol: "alert", cancel: "" });
  // Ask the database whether the block is really there.
  const saved = await db.rpc("my_blocked");
  if (saved.error || !saved.data?.some(p => p.id === person.uid))
    return ask({ title: "Not blocked", text: "The database did not save it. " + (saved.error?.message || ""), symbol: "alert", cancel: "" });
  const index = chats.indexOf(person);
  if (index >= 0) chats.splice(index, 1);
  if (person === active) leaveChat();
  renderList();
  writeCache();
  toast(`${person.name} is blocked. Unblock in Settings > Security.`);
  loadChats(true);
}
// The ONLY place a chat is added. No await inside, so two runs cannot add the same chat twice.
function claim(data) {
  let chat = chats.find(c => c.conv === data.conv) || chats.find(c => c.id === data.id);
  if (!chat) {
    chat = { bio: "", birthdate: "", online: false, lastSeen: "", loaded: false, messages: [],
      privacy: { photo: "everyone", bio: "everyone", birthdate: "nobody", online: "nobody", lastSeen: "nobody" } };
    chats.push(chat);
  }
  Object.assign(chat, data);
  contactIds.add(chat.id);
  return chat;
}
const byRecent = (a, b) => !!b.pinned - !!a.pinned || (a.lastAt || "") < (b.lastAt || "") ? 1 : (a.lastAt || "") > (b.lastAt || "") ? -1 : 0;
const redraw = chat => {
  chats.sort(byRecent);
  if (chat === active) renderMessages(chat);
  renderList();
  cacheSoon();
};

function loadCache() {
  const saved = store.getJSON("chatcache", []);
  if (!Array.isArray(saved)) return;
  for (const s of saved) {
    if (!s || !s.conv || !s.id) continue;
    const fresh = s.photoAt && Date.now() - s.photoAt < (PHOTO_VALID - 3600) * 1000; // old links may have expired
    const chat = claim({ conv: s.conv, uid: s.uid, id: s.id, name: s.name, dept: s.dept, batch: s.batch,
      photo: fresh ? s.photo : "", photoAt: fresh ? s.photoAt : 0, lastAt: s.lastAt, unread: s.unread || 0,
      pinned: s.pinned, muted: s.muted, archived: s.archived, deleted: s.deleted, markedUnread: s.markedUnread, clearedAt: s.clearedAt });
    if (s.last) chat.messages = [s.last];
  }
  chats.sort(byRecent);
  renderList();
}

// ---------- Refresh (one at a time) ----------
const ready = (async () => {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return false;
  myUid = session.user.id;
  return true;
})();

let running = null, rerun = false, synced = false;
// loadChats()      : refresh, or reuse the refresh that is already running.
// loadChats(true)  : same, but if one is running, run once more after it (used after New chat).
function loadChats(again = false) {
  if (running) { if (again) rerun = true; return running; }
  running = (async () => {
    try {
      if (!await ready) return;
      do { rerun = false; await syncChats(); } while (rerun);
    } catch (error) { toast("Could not load chats: " + error.message); }
    finally { running = null; }
  })();
  return running;
}

async function syncChats() {
  const [list, members, options] = await Promise.all([
    db.rpc("my_chats"), db.from("members").select("conversation_id,user_id,last_read_at"),
    db.from("chat_prefs").select("*")]);
  if (list.error || members.error) throw list.error || members.error;

  const direct = [], seenPeople = new Set(); // one chat per person
  for (const item of list.data.filter(c => !c.is_group)) {
    const uid = members.data.find(m => m.conversation_id === item.id && m.user_id !== myUid)?.user_id;
    if (!uid || seenPeople.has(uid)) continue;
    seenPeople.add(uid);
    direct.push({ item, uid });
  }
  const uids = direct.map(d => d.uid);
  const photoAge = uid => chats.find(c => c.uid === uid)?.photoAt || 0;
  const stale = uids.filter(uid => Date.now() - photoAge(uid) > PHOTO_FRESH);
  const needLast = new Set(direct.filter(d => shown(d.item.id)?.lastAt !== d.item.last_at).map(d => d.item.id));

  // All network calls together: profiles, picture links, and the newest message of changed chats.
  const [people, signed, lasts] = await Promise.all([
    uids.length ? db.from("profiles").select("*").in("id", uids) : { data: [] },
    stale.length ? db.storage.from("avatars").createSignedUrls(stale.map(u => u + ".jpg"), PHOTO_VALID) : { data: [] },
    Promise.all([...needLast].map(conv => db.from("messages").select("*").eq("conversation_id", conv)
      .order("id", { ascending: false }).limit(1).then(r => [conv, r.data?.[0]])))
  ]);
  if (people.error) throw people.error;
  // How many messages I have not read, in each unread chat.
  const counts = new Map(await Promise.all(direct.filter(d => d.item.unread).map(async d => {
    const since = members.data.find(m => m.conversation_id === d.item.id && m.user_id === myUid)?.last_read_at;
    let query = db.from("messages").select("id", { count: "exact", head: true }).eq("conversation_id", d.item.id).neq("sender_id", myUid);
    if (since) query = query.gt("created_at", since);
    const { count, error } = await query;
    return [d.item.id, error ? undefined : count];
  })));
  const photoOf = {}, lastOf = new Map(lasts);
  (signed.data || []).forEach(s => { if (s.signedUrl) photoOf[s.path.replace(/\.jpg$/, "")] = s.signedUrl; });

  // From here to the end of the function there is NO await.
  const prefs = new Map((options.data || []).map(p => [p.conversation_id, p]));
  let changed = false;
  const reload = [];
  const keep = new Set(); // chats that still exist for me (blocked chats are not sent by the server)
  for (const { item, uid } of direct) {
    const person = people.data.find(p => p.id === uid);
    if (!person) continue;
    keep.add(item.id);
    const before = sig(shown(item.id) || chats.find(c => c.id === person.nuchat_id));
    const lastKnown = Date.parse(shown(item.id)?.lastAt) || 0;
    const chat = claim({ conv: item.id, uid, id: person.nuchat_id, name: person.full_name,
      dept: person.department, batch: person.batch, lastAt: item.last_at });
    if (stale.includes(uid) && !signed.error) { chat.photo = photoOf[uid] || ""; chat.photoAt = Date.now(); }
    if (!options.error) {
      const p = prefs.get(item.id) || {};
      Object.assign(chat, { pinned: !!p.pinned, muted: !!p.muted, archived: !!p.archived, deleted: !!p.deleted,
        markedUnread: !!p.marked_unread, clearedAt: p.cleared_at || "" });
      dropCleared(chat); // cleared on another device
    }
    if (needLast.has(item.id)) {
      const row = lastOf.get(item.id);
      if (chat.loaded) { // full history is in memory: add the new message and re-read it when needed
        if (row && !chat.messages.some(m => m.key === row.id)) chat.messages.push(asMessage(row));
        chat.loaded = false;
        if (chat === active) reload.push(chat);
      } else {
        chat.messages = row ? [asMessage(row)]
          : item.preview && !(Date.parse(item.last_at) <= Date.parse(chat.clearedAt))
            ? [{ key: "preview", text: item.preview, time: item.last_at ? clock(item.last_at) : "", at: item.last_at, mine: false }] : [];
      }
    }
    // Read or unread is shared between my devices.
    const newest = chat.messages.at(-1);
    if (!seeing(chat)) {
      const count = counts.get(item.id), newerHere = Date.parse(chat.lastAt) > Date.parse(item.last_at);
      if (count !== undefined) chat.unread = newerHere ? Math.max(count, chat.unread || 0) : count;
      else if (!item.unread && !newerHere) chat.unread = 0;
      if (synced && item.unread && newest && !newest.mine && Date.parse(item.last_at) > lastKnown) announce(chat, newest.key, newest.text);
    }
    if (sig(chat) !== before) changed = true;
  }
  for (let i = chats.length - 1; i >= 0; i--) {
    if (chats[i].conv && !keep.has(chats[i].conv)) {
      if (chats[i] === active) leaveChat();
      chats.splice(i, 1);
      changed = true;
    }
  }
  chats.sort(byRecent);
  if (changed) renderList();
  synced = true;
  reload.forEach(loadHistory);
  refreshPresence();
  cacheSoon();
  console.info("NUChat: chat list refreshed from server at", Math.round(performance.now()), "ms after page start");
}

// ---------- Full history: only when a chat is opened ----------
const loadingHistory = new Map();
function loadHistory(chat) {
  if (!chat.conv || chat.loaded) return;
  if (loadingHistory.has(chat)) return loadingHistory.get(chat);
  const job = (async () => {
    if (!await ready) return;
    const { data, error } = await db.from("messages").select("*").eq("conversation_id", chat.conv)
      .order("id", { ascending: false }).limit(100);
    if (error) return toast("Could not load messages: " + error.message);
    const rows = data.reverse().map(asMessage), have = new Set(rows.map(m => m.key));
    // keep anything that arrived while we were loading
    const extra = chat.messages.filter(m => m.key != null && m.key !== "preview" && !have.has(m.key));
    chat.messages = rows.concat(extra);
    chat.loaded = true;
    redraw(chat);
  })().finally(() => loadingHistory.delete(chat));
  loadingHistory.set(chat, job);
  return job;
}
const openChatCore = openChat;
openChat = chat => {
  const wasUnread = chat.unread || chat.markedUnread;
  openChatCore(chat);
  if (chat.conv && wasUnread) markRead(chat); else if (chat.conv) db.rpc("mark_read", { chat: chat.conv }).then(() => {});
  cacheSoon();
  loadHistory(chat);
};

// ---------- Chat menu actions ----------
function dropCleared(chat) {
  if (!chat.clearedAt) return;
  const from = Date.parse(chat.clearedAt);
  chat.messages = chat.messages.filter(m => m.sending || Date.parse(m.at) > from);
}
function refreshList() {
  chats.sort(byRecent);
  renderList();
  writeCache();
}
// column: the name in the database. field: the name used on this page.
async function setOption(chat, column, field, value) {
  const before = chat[field];
  chat[field] = value; // show it at once
  refreshList();
  const { error } = await db.rpc("set_chat_option", { chat: chat.conv, option: column, value });
  if (error) { chat[field] = before; refreshList(); toast("Not saved: " + error.message); }
}
async function markRead(chat) {
  chat.unread = 0;
  if (chat.markedUnread) await setOption(chat, "marked_unread", "markedUnread", false); else refreshList();
  await db.rpc("mark_read", { chat: chat.conv });
}
const markUnread = chat => setOption(chat, "marked_unread", "markedUnread", true);

async function clearChat(chat, remove) {
  const sure = await ask(remove
    ? { title: "Delete this chat?", text: `Your chat with ${chat.name} is removed only for you. They keep their copy.`, ok: "Delete", symbol: "trash", danger: true }
    : { title: "Clear this chat?", text: `All messages with ${chat.name} are cleared only for you.`, ok: "Clear", symbol: "trash", danger: true });
  if (!sure) return;
  const { data, error } = await db.rpc("clear_chat", { chat: chat.conv, remove });
  if (error) return toast("Could not " + (remove ? "delete: " : "clear: ") + error.message);
  Object.assign(chat, { clearedAt: data, unread: 0, markedUnread: false, deleted: remove });
  if (remove) Object.assign(chat, { pinned: false, archived: false });
  dropCleared(chat);
  if (chat === active) { if (remove) leaveChat(); else renderMessages(chat); }
  refreshList();
  toast(remove ? "Chat deleted." : "Chat cleared.");
}

// ---------- Online and last seen ----------
function lastSeenText(iso) {
  if (!iso) return "";
  const day = dayLabel(iso);
  return `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : "on " + day} at ${clock(iso)}`;
}
// The server has already applied the other student's privacy settings.
function applyPresence(info) {
  const chat = chats.find(c => c.uid === info.user_id);
  if (!chat) return false;
  const lastSeen = lastSeenText(info.last_seen);
  chat.privacy = { ...chat.privacy, online: "everyone", lastSeen: "everyone" };
  if (chat.online === info.online && chat.lastSeen === lastSeen) return false;
  chat.online = info.online;
  chat.lastSeen = lastSeen;
  return true;
}
function showPresence(changed) {
  if (!changed.length) return;
  if (!rowMenu) renderList(); // do not pull an open menu away
  if (active && changed.includes(active.uid)) {
    refreshHeader();
    if (typeof fillPanel === "function") fillPanel();
  }
}
async function refreshPresence() {
  const ids = chats.filter(c => c.uid).map(c => c.uid);
  if (!ids.length || document.hidden || !navigator.onLine) return;
  const { data, error } = await db.rpc("get_presence", { p_ids: ids });
  if (error) return;
  // Anyone the server no longer reports (for example after a block) is shown as offline.
  const found = new Map((data || []).map(info => [info.user_id, info]));
  showPresence(ids.filter(id => applyPresence(found.get(id) || { user_id: id, online: false, last_seen: null })));
}
if (!isGroups) {
  setInterval(refreshPresence, 10000); // catches a closed laptop or lost internet
  document.addEventListener("visibilitychange", refreshPresence);
  addEventListener("online", () => loadChats(true));
  // Without internet we cannot know who is online, so no green dots.
  addEventListener("offline", () => showPresence(chats.filter(c => c.online).map(c => { c.online = false; c.lastSeen = ""; return c.uid; })));
}

// ---------- Sending ----------
async function addMessage(chat, text) {
  if (!chat.conv) return;
  const draft = { text, time: clock(Date.now()), at: new Date().toISOString(), mine: true, sending: true }; // clock icon while sending
  chat.messages.push(draft);
  redraw(chat);
  const { data, error } = await db.from("messages").insert({ conversation_id: chat.conv, body: text }).select().single();
  const refused = error && error.code === "42501"; // the server refused (for example, a block)
  if (error) toast(refused ? "Message not sent." : "Not sent: " + error.message);
  chat.messages = chat.messages.filter(m => m !== draft && !(data && m.key === data.id));
  if (data) { chat.markedUnread = false; db.rpc("mark_read", { chat: chat.conv }).then(() => {}); }
  if (data) { chat.messages.push(asMessage(data)); chat.lastAt = data.created_at; }
  redraw(chat);
  if (refused) loadChats(true); // find out if this chat is gone
}

// ---------- New chat ----------
$("finder-form").onsubmit = async event => {
  event.preventDefault();
  const raw = $("finder-id").value.trim();
  if (!raw) return finderMessage("Enter a 10-digit NUChat ID.");
  if (!/^[0-9 ]+$/.test(raw)) return finderMessage("A NUChat ID has digits only. Names, emails and student IDs cannot be used.");
  const id = raw.replace(/ /g, "");
  if (id.length !== 10) return finderMessage("A NUChat ID has exactly 10 digits.");
  if (id === getProfile().id) return finderMessage("That is your own NUChat ID.");
  const { data, error } = await db.rpc("find_student", { search_id: id });
  if (error || !data.length) return finderMessage(error ? error.message : "No student has that NUChat ID.");
  finderMessage("");
  const student = data[0], card = el("div", "found");
  const open = el("button", "primary", "Message");
  open.type = "button";
  open.onclick = async () => {
    open.disabled = true; // a double click must not start the chat twice
    const started = await db.rpc("start_chat_by_id", { search_id: id });
    if (started.error) { open.disabled = false; return finderMessage(started.error.message); }
    // If I had deleted or archived this chat, bring it back.
    await db.rpc("set_chat_option", { chat: started.data, option: "deleted", value: false });
    await loadChats(true);
    $("finder").close();
    if (shown(started.data)) openChat(shown(started.data));
  };
  card.append(avatarEl({ photo: await downloadPhoto(student.id), size: "big", label: student.full_name }),
    el("h3", "", student.full_name), el("p", "", student.department), open);
  $("finder-result").replaceChildren(card);
};

// ---------- Alerts for new messages (settings: Notifications) ----------
function beep() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  const ctx = new Audio();
  [660, 880].forEach((hz, i) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + i * 0.14;
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  });
  setTimeout(() => ctx.close(), 600);
}
// "Seeing" a chat means it is really on screen, not just the last one opened.
const seeing = chat => chat === active && !document.hidden && document.body.classList.contains("open")
  && !document.body.classList.contains("anon-mode");
function goToChat(chat) {
  if (document.body.classList.contains("anon-mode")) $("tab-messages").click();
  openChat(chat);
}
const announced = new Set(); // so one message never pops up twice
function announce(chat, key, text) {
  if (announced.has(key)) return;
  announced.add(key);
  const { notify } = getSettings();
  if (!notify.messages || chat.muted) return;
  messagePopup({ name: chat.name, text, photo: chat.photo, onOpen: () => goToChat(chat) });
  if (notify.sound) beep();
}
document.addEventListener("visibilitychange", () => { if (active && seeing(active) && active.unread) markRead(active); });
// A second way to find new messages, in case the live connection drops.
if (!isGroups) setInterval(() => loadChats(), 8000);

// ---------- Start: draw the saved list first, then go online ----------
if (!isGroups) {
  loadCache();
  console.info("NUChat: chat list drawn from saved copy at", Math.round(performance.now()), "ms after page start");
}
ready.then(async ok => {
  if (!ok) return;
  loadChats().then(() => {
    const wanted = shown(new URLSearchParams(location.search).get("chat"));
    if (wanted) { history.replaceState(null, "", location.pathname); goToChat(wanted); }
  });
  db.rpc("my_connection_requests").then(({ data }) => {
    if (data && data.length) toast(`You have ${data.length} connection request${data.length > 1 ? "s" : ""}. Open Explorer, then Requests.`);
  });
  await db.realtime.setAuth();
  db.channel("user:" + myUid, { config: { private: true } })
    .on("broadcast", { event: "new_message" }, ({ payload }) => {
      const chat = shown(payload.conversation_id);
      if (!chat) return loadChats(true); // a chat we do not know yet
      if (chat.messages.some(m => m.key === payload.id)) return;
      const message = asMessage(payload);
      if (chat.loaded) chat.messages.push(message); else chat.messages = [message];
      chat.lastAt = payload.created_at || new Date().toISOString();
      if (!message.mine && !seeing(chat)) {
        chat.unread = (chat.unread || 0) + 1;
        announce(chat, message.key, message.text);
      }
      redraw(chat);
      if (!message.mine && seeing(chat))
        db.rpc("mark_read", { chat: chat.conv }).then(() => {});
    })
    .on("broadcast", { event: "presence" }, ({ payload }) => showPresence(applyPresence(payload) ? [payload.user_id] : []))
    .subscribe(status => { if (status === "SUBSCRIBED") loadChats(); });
});