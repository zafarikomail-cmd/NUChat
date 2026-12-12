// Anonymous chat with REAL students. Kept apart from regular chats.
//
// HOW IT WORKS (needs sql/anon.sql to have been run in Supabase)
//  - You choose your gender and who you want to meet. anon_join() puts you in a waiting list; the database
//    matches two students only when BOTH choices fit each other (your gender fits their wish and theirs fits yours).
//  - Messages are never stored. They go straight between the two students on a private realtime channel
//    "anon:<session id>". Only those two students may join it (database rule).
//  - You never receive the other person's id, name or gender.
//  - Add contact: when BOTH press it, the database creates a normal chat and both identities appear in Messages.
//
// NO-TRACE RULE
//  - A live anonymous chat exists only in memory. It is never saved in this browser.
//  - Next, End, Back, opening another conversation, a new search, reload or closing the tab forget it.
//    The database deletes the session row once both people have left (unless a contact request is waiting).
//    No blocked list is kept for skipping. (Block is a separate, deliberate choice, kept in the database.)
//  - Only added contacts (now normal contacts) are remembered in this browser, and waiting contact requests
//    (those live in the database and keep no messages).
//  - Closing a tab cannot always reach the server in time. The database therefore drops waiting students
//    that stopped checking in for 30 seconds and clears old sessions by itself. See README.md, "Anonymous chat".
const ANON_TIMEOUT = 45000, REQUEST_POLL = 30000;
const pending = s => s.request === "in" || s.request === "out";
const accepted = s => s.request === "accepted";
const live = s => s.status === "active";
const gone = s => !!s.gone;
// Your dropdown labels are turned into the plain words the database compares.
const normWish = v => { v = String(v || "").trim().toLowerCase();
  return ["man", "men", "male", "boy", "boys"].includes(v) ? "male"
    : ["woman", "women", "female", "girl", "girls"].includes(v) ? "female"
    : ["", "any", "anyone", "everyone", "all"].includes(v) ? "anyone" : v.slice(0, 20); };
const normGender = v => { const w = normWish(v); return w === "anyone" ? "" : w; };

// Old demo data (fake people) is dropped. Only added contacts that have a real chat are kept.
const anon = { gender: "", want: "", sessions: [], unseen: false, ...store.getJSON("anon", {}) };
delete anon.blocked; delete anon.connected;
anon.sessions = (Array.isArray(anon.sessions) ? anon.sessions : []).filter(s => accepted(s) && s.conv);
anon.unseen = false;
let current = null, section = "active", searchTimer = null, searchingNow = false, searchRun = 0, channel = null;
let clockTimer = null, searchBegan = 0, lastCheck = 0, checkFailed = false; // for the Searching screen
const placeholder = $("anon-text").placeholder;

function persist() {
  store.setJSON("anon", { gender: anon.gender, want: anon.want,
    sessions: anon.sessions.filter(accepted).map(s => ({ key: s.key, status: s.status === "archived" ? "archived" : "ended",
      was: s.was, request: "accepted", conv: s.conv, messages: s.messages })) });
}
const save = () => {
  anon.sessions = anon.sessions.filter(s => live(s) || accepted(s) || pending(s));
  anon.unseen = anon.unseen && anon.sessions.some(s => s.request === "in");
  persist();
  drawList();
};
const time = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const anonAvatar = () => avatarEl({ label: "Anonymous" });
const chatOf = s => chats.find(c => String(c.conv) === String(s.conv));
function button(label, action, cls = "secondary") {
  const b = el("button", cls, label);
  b.type = "button";
  b.onclick = action;
  return b;
}
const quiet = promise => Promise.resolve(promise).then(r => r, () => {}); // fire and forget

// ---------- The "Searching" screen: it must never look frozen ----------
// It shows a moving clock, a progress bar, your choices, when the server was last asked, and a tip that changes with time.
const WHO_WORDS = { male: "Male students", female: "Female students", anyone: "Anyone" };
const clockText = ms => { const sec = Math.floor(ms / 1000); return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); };
const searchUI = { clock: el("span", "anon-clock"), you: el("span", "anon-pill"), want: el("span", "anon-pill"),
  problem: el("small", "anon-problem"), tip: el("p", "anon-tip") };
searchUI.problem.textContent = "Connection problem. Trying again…";
const radar = el("div", "anon-radar");
radar.setAttribute("aria-hidden", "true");
const radarCore = el("b");
radarCore.innerHTML = icon("search");
radar.append(el("i"), el("i"), el("i"), radarCore);
const pills = el("div", "anon-pills");
pills.append(searchUI.you, searchUI.want);
const searchBody = el("div", "anon-search-body");
searchBody.append(radar, el("b", "anon-search-title", "Looking for someone…"), searchUI.clock, pills, searchUI.problem, searchUI.tip);
$("anon-searching").setAttribute("aria-live", "off"); // the clock changes every second: do not read it out
$("anon-searching").replaceChildren(searchBody, button("Stop search", () => showStart(), "secondary anon-stop"));

// Shown when nobody matched in time.
const nobodyText = el("p", "anon-tip");
const nobodyIcon = el("div", "anon-nobody-icon");
nobodyIcon.setAttribute("aria-hidden", "true");
nobodyIcon.innerHTML = icon("search");
const nobodyBody = el("div", "anon-search-body");
nobodyBody.append(nobodyIcon, el("b", "anon-search-title", "No one is available right now"), nobodyText);
const nobodyActions = el("div", "anon-actions-row");
nobodyActions.append(button("Try again", () => findSomeone(), "primary"), button("Change options", () => showStart(), "secondary"));
$("anon-nobody").setAttribute("role", "status");
$("anon-nobody").replaceChildren(nobodyBody, nobodyActions);
function showNobody() {
  stopSearch(); // also takes me off the waiting list on the server
  const wish = normWish(anon.want);
  nobodyText.textContent = "Nobody who is searching right now fits your choices." +
    (wish !== "anyone" ? " Choosing “Anyone” helps you meet more people." : " Please try again in a moment.");
  $("anon-searching").hidden = true;
  $("anon-nobody").hidden = false;
  nobodyActions.firstElementChild.focus();
}
// A message that stays on the start screen (a toast disappears too fast to read).
const anonNote = el("p", "anon-note");
anonNote.hidden = true;
anonNote.setAttribute("role", "status");
$("anon-find").before(anonNote);
const setNote = text => { anonNote.textContent = text || ""; anonNote.hidden = !text; };

function drawSearching() {
  const ms = searchBegan ? Date.now() - searchBegan : 0, secs = ms / 1000;
  const gender = normGender(anon.gender), wish = normWish(anon.want);
  searchUI.clock.textContent = clockText(ms);
  searchUI.you.textContent = `You: ${gender ? (gender === "male" ? "Male" : "Female") : "Not shared"}`;
  searchUI.want.textContent = `Looking for: ${WHO_WORDS[wish] || wish}`;
  searchUI.problem.hidden = !checkFailed;
  let tip = "You can keep this page open. We will tell you as soon as someone fits.";
  if (secs >= 10) tip = "Still looking. You only match with someone who is searching right now and whose choices fit yours.";
  if (secs >= 25 && wish !== "anyone") tip = gender ? "No match yet. Choosing “Anyone” helps you meet more people."
    : "You chose “Prefer not to say”, so you can only meet people who chose “Anyone”. Choose your gender, or “Anyone”, to be found more easily.";
  searchUI.tip.textContent = tip;
}
function startClock() {
  clearInterval(clockTimer);
  clockTimer = setInterval(drawSearching, 1000);
  drawSearching();
}

// ---------- Leaving: nothing is left behind ----------
function closeChannel() {
  if (channel) { try { db.removeChannel(channel); } catch { /* ignore */ } }
  channel = null;
}
function leaveRemote(s) {
  if (channel) quiet(channel.send({ type: "broadcast", event: "left", payload: {} }));
  closeChannel();
  quiet(db.rpc("anon_leave", { p_session: s.key }).then(syncRequests));
}
// Forget one conversation on this screen. Added contacts stay; a waiting request stays but keeps no messages.
function forget(s) {
  if (!s) return;
  if (live(s) && !accepted(s)) leaveRemote(s);
  if (accepted(s)) { /* a normal contact now */ }
  else if (pending(s)) { s.status = "ended"; s.messages = []; s.gone = false; }
  else anon.sessions = anon.sessions.filter(x => x !== s);
  if (current === s) current = null;
}
const endLive = () => anon.sessions.filter(live).forEach(forget); // there is never more than one
function stopSearch(cancelRemote = true) {
  clearInterval(searchTimer);
  searchTimer = null;
  clearInterval(clockTimer);
  clockTimer = null;
  searchRun++;
  if (searchingNow && cancelRemote) quiet(db.rpc("anon_cancel"));
  searchingNow = false;
}
addEventListener("pagehide", () => { stopSearch(); endLive(); persist(); }); // closing the tab or reloading

function setMode(on) {
  document.body.classList.toggle("anon-mode", on);
  document.body.classList.remove("open");
  $("tab-messages").setAttribute("aria-selected", !on);
  $("tab-anon").setAttribute("aria-selected", on);
  if (on) drawList();
}

function drawList() {
  $("anon-dot").hidden = !(anon.unseen && getSettings().notify.messages);
  $$("[data-section]").forEach(b => b.setAttribute("aria-selected", b.dataset.section === section));
  const row = s => {
    const item = button("", () => openSession(s), s === current ? "row active" : "row");
    const body = el("span", "body");
    const last = s.messages.at(-1);
    const note = section === "requests" ? (s.request === "in" ? "Wants to add you" : "Request pending") : last?.text || "No messages yet";
    const top = el("span", "line"), bottom = el("span", "line");
    top.append(el("b", "", accepted(s) ? chatOf(s)?.name || "Contact" : "Anonymous"), el("small", "time", last?.time || ""));
    bottom.append(el("small", "preview", note));
    body.append(top, bottom);
    item.append(anonAvatar(), body);
    return item;
  };
  const of = test => anon.sessions.filter(test).map(row);
  let nodes;
  if (section === "requests") nodes = of(pending);
  else if (section === "archived") nodes = of(s => s.status === "archived");
  else {
    const ended = of(s => s.status === "ended" && accepted(s));
    nodes = [...of(live), ...(ended.length ? [el("p", "anon-label", "Added contacts"), ...ended] : [])];
  }
  $("anon-items").replaceChildren(...(nodes.length ? nodes : [el("p", "no-results", "Nothing here yet.")]));
}

function showStart() {
  stopSearch();
  endLive(); // leaving a live chat forgets it
  current = null;
  $("anon-room").hidden = true;
  $("anon-start").hidden = false;
  $("anon-form").hidden = false;
  $("anon-searching").hidden = true;
  $("anon-nobody").hidden = true;
  $("anon-start").classList.remove("is-searching");
  setNote("");
  save();
}

// ---------- Finding a real person ----------
async function findSomeone() {
  showStart();
  document.body.classList.add("open");
  if (!anon.want) return toast("Choose who you want to match with.");
  $("anon-form").hidden = true;
  $("anon-start").classList.add("is-searching");
  $("anon-searching").hidden = false;
  searchingNow = true;
  const mine = searchRun;
  searchBegan = Date.now(); lastCheck = 0; checkFailed = false;
  startClock(); // the screen starts moving at once, before the server answers
  const { data, error } = await db.rpc("anon_join", { p_gender: normGender(anon.gender), p_wants: normWish(anon.want) });
  if (mine !== searchRun) { // cancelled while we were asking
    if (data?.state === "matched") quiet(db.rpc("anon_leave", { p_session: data.session }));
    return;
  }
  if (error) { stopSearch(false); showStart(); setNote(error.message); return toast(error.message); }
  if (data.state === "matched") { stopSearch(false); return startAnonSession(data.session); }
  lastCheck = Date.now();
  searchTimer = setInterval(async () => {
    if (mine !== searchRun) return;
    if (Date.now() - searchBegan > ANON_TIMEOUT) return showNobody();
    const result = await db.rpc("anon_status");
    if (mine !== searchRun) return;
    if (result.error || !result.data) { checkFailed = true; return drawSearching(); }
    checkFailed = false;
    lastCheck = Date.now();
    if (result.data.state === "matched") { stopSearch(false); startAnonSession(result.data.session); }
    else if (result.data.state === "idle") { stopSearch(false); showStart(); setNote("The search stopped. Please try again."); toast("The search stopped. Please try again."); }
  }, 2500);
}

function startAnonSession(sid) {
  endLive();
  const session = { key: sid, status: "active", request: "", messages: [], here: false, seen: false, gone: false };
  anon.sessions.unshift(session);
  save();
  openSession(session);
  openChannel(session);
}

// The private channel between the two students. Messages are never stored.
async function openChannel(s) {
  try { await db.realtime.setAuth(); } catch { /* the subscribe below reports problems */ }
  if (!live(s) || !anon.sessions.includes(s)) return;
  const ch = db.channel("anon:" + s.key, { config: { private: true, broadcast: { self: false }, presence: { key: crypto.randomUUID() } } });
  channel = ch;
  const redrawIf = () => { if (current === s) drawRoom(); drawList(); };
  ch.on("broadcast", { event: "msg" }, ({ payload }) => {
      if (!live(s) || s.gone) return;
      s.messages.push({ text: String(payload?.text || "").slice(0, 2000), time: time(), mine: false });
      redrawIf();
    })
    .on("broadcast", { event: "add" }, () => {
      if (!live(s) || s.request) return;
      s.request = "in";
      anon.unseen = true;
      save();
      redrawIf();
    })
    .on("broadcast", { event: "rejected" }, () => { if (live(s) && s.request === "out") { s.request = "rejected"; redrawIf(); } })
    .on("broadcast", { event: "connected" }, () => connect(s))
    .on("broadcast", { event: "left" }, () => partnerLeft(s))
    .on("presence", { event: "sync" }, () => {
      const here = Object.keys(ch.presenceState()).length >= 2;
      const changed = here !== s.here;
      s.here = here;
      if (here) s.seen = true;
      if (!here && s.seen) return partnerLeft(s); // the other person closed the page
      if (changed) redrawIf();
    })
    .subscribe(async status => {
      if (status === "SUBSCRIBED") await ch.track({ on: 1 });
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") toast("Could not open the anonymous chat. Please press Next to try again.");
    });
}

function partnerLeft(s) {
  if (!live(s) || s.gone) return;
  s.gone = true;
  s.here = false;
  if (current === s) drawRoom();
}

// ---------- The room ----------
function openSession(s) {
  stopSearch();
  if (current && current !== s && live(current)) forget(current); // leaving a live chat forgets it
  current = s;
  if (s.request === "in") anon.unseen = false;
  $("anon-start").hidden = true;
  $("anon-room").hidden = false;
  document.body.classList.add("open");
  drawRoom();
  save();
}

function drawRoom() {
  const s = current;
  if (!s) return;
  const isLive = live(s), talking = isLive && !s.gone;
  $("anon-archive").hidden = !(accepted(s) && s.status !== "archived"); // only added contacts can be archived
  $("anon-block").hidden = accepted(s);
  $("anon-status").textContent = isLive ? (s.gone ? "The other person left" : s.here ? "Anonymous chat" : "Connecting…")
    : s.status === "archived" ? "Archived" : "Ended";
  $("anon-messages").replaceChildren(...s.messages.map(m => {
    const bubble = el("div", m.mine ? "bubble mine" : "bubble");
    bubble.append(el("span", "", m.text), el("small", "", m.time));
    return bubble;
  }));
  $("anon-messages").scrollTop = $("anon-messages").scrollHeight;

  const info = [];
  if (s.request === "out") info.push(el("span", "", "Contact request sent. You will see their name if they accept."),
    button("Cancel request", () => withdraw(s)));
  if (s.request === "in") info.push(el("span", "", "This person wants to add you. Accepting shows both identities."),
    button("Accept", () => addContact(s), "primary"), button("Reject", () => reject(s)));
  if (s.request === "rejected") info.push(el("span", "", "Contact request closed."));
  if (accepted(s)) {
    const chat = chatOf(s);
    info.push(chat ? avatarFor(chat) : anonAvatar(), el("span", "", chat ? `Connected with ${chat.name}.` : "Connected."),
      button("Message", () => {
        const target = chatOf(s);
        if (!target) return toast("The chat is still loading. Try again in a moment.");
        setMode(false);
        openChat(target);
      }, "primary"));
  }
  $("anon-request").replaceChildren(...info);

  $("anon-composer").hidden = !isLive;
  $("anon-text").disabled = !talking || !s.here;
  $("anon-text").placeholder = !isLive ? placeholder : s.gone ? "The other person left" : s.here ? placeholder : "Connecting…";
  const actions = [];
  if (isLive) {
    const add = button("Add contact", () => addContact(s));
    add.disabled = !!s.request;
    actions.push(add,
      button("Next", () => { if (confirm("End this chat and find someone else? Everything about this chat is removed, unless you added this person.")) { forget(s); save(); findSomeone(); } }),
      button("End", () => { if (confirm("End this chat? Everything about this chat is removed, unless you added this person.")) { forget(s); save(); showStart(); } }, "secondary danger-text"));
  } else if (s.status === "ended" && accepted(s)) {
    actions.push(button("Archive", archive));
  } else if (s.status === "archived") {
    actions.push(button("Restore", () => { s.status = s.was || "ended"; section = "active"; save(); drawRoom(); }),
      button("Delete permanently", () => {
        if (!confirm("Delete this conversation from your history?")) return;
        anon.sessions = anon.sessions.filter(x => x !== s);
        save();
        showStart();
      }, "secondary danger-text"));
  }
  $("anon-actions").replaceChildren(...actions);
}

// ---------- Contact requests (both must agree) ----------
async function addContact(s) {
  const { data, error } = await db.rpc("anon_add", { p_session: s.key });
  if (error) return toast(error.message);
  if (data.connected) {
    if (channel && live(s)) quiet(channel.send({ type: "broadcast", event: "connected", payload: {} }));
    return connect(s, data.conversation);
  }
  s.request = "out";
  if (channel && live(s)) quiet(channel.send({ type: "broadcast", event: "add", payload: {} }));
  save();
  if (current === s) drawRoom();
}

// Both agreed: a normal chat now exists. Its identities show up in Messages.
async function connect(s, conv) {
  if (accepted(s)) return;
  if (!conv) {
    const result = await db.rpc("anon_connection", { p_session: s.key });
    conv = result.data;
  }
  if (!conv) return toast("The contact could not be created. Please try again.");
  if (live(s)) leaveRemote(s);
  s.request = "accepted";
  s.status = "ended";
  s.gone = false;
  s.conv = conv;
  await loadChats(true); // from backend-chat.js: shows the new chat in Messages
  save();
  if (current === s) drawRoom();
}

async function withdraw(s) {
  await quiet(db.rpc("anon_withdraw", { p_session: s.key }));
  if (live(s)) { s.request = ""; save(); drawRoom(); }
  else { anon.sessions = anon.sessions.filter(x => x !== s); if (current === s) current = null; showStart(); }
}
async function reject(s) {
  await quiet(db.rpc("anon_reject", { p_session: s.key }));
  if (live(s)) {
    if (channel) quiet(channel.send({ type: "broadcast", event: "rejected", payload: {} }));
    s.request = "rejected";
    save();
    drawRoom();
  } else { anon.sessions = anon.sessions.filter(x => x !== s); if (current === s) current = null; showStart(); }
}

// Requests that are still waiting live in the database. Only the session id is known, never who it is.
async function syncRequests() {
  const { data, error } = await db.rpc("anon_requests");
  if (error || !data) return;
  const ids = new Set(data.map(r => r.session_id));
  anon.sessions = anon.sessions.filter(s => !(pending(s) && !live(s) && !ids.has(s.key))); // answered, taken back or expired
  for (const r of data) {
    const s = anon.sessions.find(x => x.key === r.session_id);
    if (s) { if (!live(s)) s.request = r.direction; continue; }
    anon.sessions.push({ key: r.session_id, status: "ended", request: r.direction, messages: [] });
    if (r.direction === "in") anon.unseen = true;
  }
  if (current && !anon.sessions.includes(current)) return showStart();
  save();
  if (current) drawRoom();
}

function archive() {
  if (!current || !accepted(current) || current.status === "archived") return; // skipped people cannot be archived
  current.was = current.status;
  current.status = "archived";
  save();
  drawRoom();
}

$("anon-archive").onclick = archive;
$("anon-report").onclick = () => toast("Reporting is not built yet. Use Block to avoid this person.");
$("anon-block").onclick = async () => {
  const s = current;
  if (!s || accepted(s)) return;
  if (!confirm("Block this person? You will not be matched with them again.")) return;
  const { error } = await db.rpc("anon_block", { p_session: s.key });
  if (error) return toast(error.message);
  if (channel && live(s)) quiet(channel.send({ type: "broadcast", event: "left", payload: {} }));
  closeChannel();
  anon.sessions = anon.sessions.filter(x => x !== s);
  current = null;
  showStart();
  syncRequests();
};
$("anon-composer").onsubmit = event => {
  event.preventDefault();
  const s = current, text = $("anon-text").value.trim().slice(0, 2000);
  if (!text || !s || !live(s) || s.gone || !s.here || !channel) return;
  channel.send({ type: "broadcast", event: "msg", payload: { text } });
  s.messages.push({ text, time: time(), mine: true });
  $("anon-text").value = "";
  drawRoom();
  drawList();
};
["gender", "want"].forEach(key => {
  $("anon-" + key).value = anon[key];
  $("anon-" + key).onchange = event => { anon[key] = event.target.value; save(); syncFind(); };
});

// ---------- Choice cards (they drive the hidden selects, so the rest of the code is unchanged) ----------
const CHOICE_LABEL = { "": "Prefer not to say", male: "Male", female: "Female", anyone: "Anyone" };
const CHOICE_ICON = { "": "lock", male: "user", female: "user", anyone: "groups" };
function syncFind() {
  $("anon-find").disabled = !anon.want;
  $("anon-hint").hidden = !!anon.want;
}
function buildChoices(key) {
  const select = $("anon-" + key), holder = document.querySelector(`[data-choices="${key}"]`);
  select.hidden = true;
  const cards = [...select.options].filter(o => o.value || key === "gender").map(option => {
    const card = el("button", "anon-card");
    card.type = "button";
    card.setAttribute("role", "radio");
    card.dataset.value = option.value;
    card.innerHTML = icon(CHOICE_ICON[option.value] || "user");
    card.append(el("span", "", CHOICE_LABEL[option.value] || option.text));
    card.onclick = () => {
      select.value = option.value;
      select.dispatchEvent(new Event("change")); // saves the choice and updates the Find button
      paint();
    };
    return card;
  });
  const paint = () => cards.forEach(card => card.setAttribute("aria-checked", String(card.dataset.value === select.value)));
  holder.replaceChildren(...cards);
  paint();
}
buildChoices("gender");
buildChoices("want");
syncFind();
$("anon-find").onclick = findSomeone;
$("anon-new").onclick = () => { showStart(); document.body.classList.add("open"); };
$("anon-back").onclick = $("anon-start-back").onclick = () => { showStart(); document.body.classList.remove("open"); };
$$("[data-section]").forEach(b => {
  b.onclick = () => { section = b.dataset.section; if (section === "requests") anon.unseen = false; save(); };
});
$("tab-messages").onclick = () => setMode(false);
$("tab-anon").onclick = () => setMode(true);
persist(); // writes the cleaned list, so old demo data and old traces are gone
drawList();
addEventListener("load", syncRequests);
setInterval(() => { if (!document.hidden) syncRequests(); }, REQUEST_POLL);