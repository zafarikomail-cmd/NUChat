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
const sig = c => c ? [c.name, c.photo, c.lastAt, c.messages.at(-1)?.key, c.messages.length].join("|") : "";

// ---------- Local copy of the list ----------
let cacheTimer = null;
function writeCache() {
  store.setJSON("chatcache", chats.filter(c => c.conv).map(c => ({
    conv: c.conv, uid: c.uid, id: c.id, name: c.name, dept: c.dept, batch: c.batch,
    photo: c.photo || "", photoAt: c.photoAt || 0, lastAt: c.lastAt || "", unread: c.unread || 0,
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
  if (!person.uid) return;
  if (!confirm(`Block ${person.name}? You will not be able to message each other, and neither of you will see the other's details. You can unblock later in Settings > Security.`)) return;
  const { error } = await db.rpc("block_user", { target: person.uid });
  if (error) return toast("Could not block: " + error.message);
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
const byRecent = (a, b) => (a.lastAt || "") < (b.lastAt || "") ? 1 : (a.lastAt || "") > (b.lastAt || "") ? -1 : 0;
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
      photo: fresh ? s.photo : "", photoAt: fresh ? s.photoAt : 0, lastAt: s.lastAt, unread: s.unread || 0 });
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

let running = null, rerun = false;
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
  const [list, members] = await Promise.all([
    db.rpc("my_chats"), db.from("members").select("conversation_id,user_id").neq("user_id", myUid)]);
  if (list.error || members.error) throw list.error || members.error;

  const direct = [], seenPeople = new Set(); // one chat per person
  for (const item of list.data.filter(c => !c.is_group)) {
    const uid = members.data.find(m => m.conversation_id === item.id)?.user_id;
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
  const photoOf = {}, lastOf = new Map(lasts);
  (signed.data || []).forEach(s => { if (s.signedUrl) photoOf[s.path.replace(/\.jpg$/, "")] = s.signedUrl; });

  // From here to the end of the function there is NO await.
  let changed = false;
  const reload = [];
  const keep = new Set(); // chats that still exist for me (blocked chats are not sent by the server)
  for (const { item, uid } of direct) {
    const person = people.data.find(p => p.id === uid);
    if (!person) continue;
    keep.add(item.id);
    const before = sig(shown(item.id) || chats.find(c => c.id === person.nuchat_id));
    const chat = claim({ conv: item.id, uid, id: person.nuchat_id, name: person.full_name,
      dept: person.department, batch: person.batch, lastAt: item.last_at });
    if (stale.includes(uid) && !signed.error) { chat.photo = photoOf[uid] || ""; chat.photoAt = Date.now(); }
    if (needLast.has(item.id)) {
      const row = lastOf.get(item.id);
      if (chat.loaded) { // full history is in memory: add the new message and re-read it when needed
        if (row && !chat.messages.some(m => m.key === row.id)) chat.messages.push(asMessage(row));
        chat.loaded = false;
        if (chat === active) reload.push(chat);
      } else {
        chat.messages = row ? [asMessage(row)]
          : item.preview ? [{ key: "preview", text: item.preview, time: item.last_at ? clock(item.last_at) : "", mine: false }] : [];
      }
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
  reload.forEach(loadHistory);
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
openChat = chat => { openChatCore(chat); cacheSoon(); loadHistory(chat); };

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
function notifyMessage(chat) {
  const { notify } = getSettings();
  if (!notify.messages) return;
  toast(`New message from ${chat.name}`);
  if (notify.sound) beep();
}

// ---------- Start: draw the saved list first, then go online ----------
if (!isGroups) {
  loadCache();
  console.info("NUChat: chat list drawn from saved copy at", Math.round(performance.now()), "ms after page start");
}
ready.then(async ok => {
  if (!ok) return;
  loadChats();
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
      if (chat !== active && !message.mine) chat.unread = (chat.unread || 0) + 1;
      if (!message.mine && (chat !== active || document.hidden)) notifyMessage(chat);
      redraw(chat);
    })
    .subscribe(status => { if (status === "SUBSCRIBED") loadChats(); });
});