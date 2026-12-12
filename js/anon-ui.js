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
let typingTimer = null, typingStop = null, typingSentAt = 0, typingOn = false; // the "typing…" signal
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
// Anonymous "people" circling the radar.
const orbit = el("div", "anon-orbit");
for (let n = 0; n < 4; n++) {
  const seat = el("span"), face = el("em");
  face.innerHTML = icon("user");
  seat.append(face);
  orbit.append(seat);
}
radar.append(el("u", "anon-sweep"), el("i"), el("i"), el("i"), orbit, radarCore);
// A line that changes every few seconds, so there is something to read while waiting.
const WAIT_LINES = ["Waiting for someone who fits your choices", "While you wait, think of a good first line",
  "Ice-breaker: what is your go-to canteen order?", "Ice-breaker: which course surprised you most?",
  "Stay here. A match can appear at any moment", "Ice-breaker: best study spot on campus?"];
const waitLine = el("p", "anon-wait");
const dots = el("span", "anon-dots");
dots.setAttribute("aria-hidden", "true");
dots.append(el("i"), el("i"), el("i"));
const pills = el("div", "anon-pills");
pills.append(searchUI.you, searchUI.want);
const searchBody = el("div", "anon-search-body");
const searchTitle = el("b", "anon-search-title", "Looking for someone");
searchTitle.append(dots);
searchBody.append(radar, searchTitle, waitLine, searchUI.clock, pills, searchUI.problem, searchUI.tip);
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
  const line = WAIT_LINES[Math.floor(secs / 4) % WAIT_LINES.length];
  if (waitLine.textContent !== line) {
    waitLine.textContent = line;
    waitLine.classList.remove("swap");
    void waitLine.offsetWidth; // restarts the fade
    waitLine.classList.add("swap");
  }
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
  clearTimeout(typingStop); clearTimeout(typingTimer);
  typingOn = false; typingSentAt = 0;
  $("anon-text").value = ""; // nothing typed for the last person is carried over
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
      s.typing = false;
      clearTimeout(typingTimer);
      s.messages.push({ text: String(payload?.text || "").slice(0, 2000), time: time(), mine: false });
      redrawIf();
    })
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      if (!live(s) || s.gone) return;
      const on = !!payload?.on, was = !!s.typing;
      s.typing = on;
      clearTimeout(typingTimer);
      if (on) typingTimer = setTimeout(() => { if (s.typing) { s.typing = false; redrawIf(); } }, 5000); // safety: the stop signal got lost
      if (on !== was) redrawIf();
    })
    .on("broadcast", { event: "add" }, () => {
      if (!live(s) || (s.request && s.request !== "rejected")) return; // a new request is fine after a reject
      s.request = "in";
      anon.unseen = true;
      save();
      redrawIf();
    })
    .on("broadcast", { event: "rejected" }, () => { if (live(s) && s.request === "out") { s.request = "rejected"; s.rejectedByMe = false; redrawIf(); } })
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
  s.typing = false;
  clearTimeout(typingTimer);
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
  const isLive = live(s), talking = isLive && !s.gone, ready = talking && s.here;
  $("anon-archive").hidden = !(accepted(s) && s.status !== "archived"); // only added contacts can be archived
  $("anon-block").hidden = accepted(s);
  const typing = ready && !!s.typing;
  $("anon-status").textContent = isLive ? (s.gone ? "The other person left" : s.here ? (typing ? "typing…" : "Anonymous chat") : "Connecting…")
    : s.status === "archived" ? "Archived" : "Ended";
  $("anon-status").classList.toggle("is-typing", typing);
  const bubbles = s.messages.map(m => {
    const bubble = el("div", m.mine ? "bubble mine" : "bubble");
    bubble.append(el("span", "", m.text), el("small", "", m.time));
    return bubble;
  });
  if (typing) bubbles.push(typingBubble()); // three moving dots, like WhatsApp and Instagram
  $("anon-messages").replaceChildren(...bubbles);
  $("anon-messages").scrollTop = $("anon-messages").scrollHeight;

  const info = [];
  if (s.request === "out") info.push(el("span", "", "Contact request sent. You will see their name if they accept."),
    button("Cancel request", () => withdraw(s)));
  if (s.request === "in") info.push(el("span", "", "This person wants to add you. Accepting shows both identities."),
    button("Accept", () => addContact(s), "primary"), button("Reject", () => reject(s)));
  if (s.request === "rejected" && isLive) info.push(
    el("span", "", s.rejectedByMe ? "You declined this request. Changed your mind?" : "They declined your request. You can send it again."),
    button(s.rejectedByMe ? "Add contact" : "Send again", () => addContact(s), "primary"));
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

  // The message box only shows when you can really talk. Before that, a big box says what is happening.
  $("anon-composer").hidden = !ready;
  $("anon-text").disabled = !ready;
  $("anon-text").placeholder = placeholder;
  drawState(s, isLive);
  const actions = [];
  if (isLive) {
    const add = button(s.request === "out" ? "Request sent" : s.request === "in" ? "Request received" : "Add contact", () => addContact(s), "");
    add.disabled = pending(s); // after a reject you can send again
    actions.push(add,
      button("Next", async () => { if (await ask({ title: "Find someone else?", text: "This chat ends. Everything about it is removed, unless you added this person.", ok: "Next", symbol: "search" })) { forget(s); save(); findSomeone(); } }, ""),
      button("End", async () => { if (await ask({ title: "End this chat?", text: "Everything about it is removed, unless you added this person.", ok: "End chat", symbol: "logout", danger: true })) { forget(s); save(); showStart(); } }, "danger-text"));
  } else if (s.status === "ended" && accepted(s)) {
    actions.push(button("Archive", archive, ""));
  } else if (s.status === "archived") {
    actions.push(button("Restore", () => { s.status = s.was || "ended"; section = "active"; save(); drawRoom(); }, ""),
      button("Delete permanently", async () => {
        if (!await ask({ title: "Delete this conversation?", text: "It is removed from your history.", ok: "Delete", symbol: "trash", danger: true })) return;
        anon.sessions = anon.sessions.filter(x => x !== s);
        save();
        showStart();
      }, "danger-text"));
  }
  $("anon-actions").replaceChildren(...actions);
  $("anon-more").hidden = !actions.length;
}

function typingBubble() {
  const bubble = el("div", "bubble typing"), dots = el("span", "anon-dots");
  dots.setAttribute("aria-hidden", "true");
  dots.append(el("i"), el("i"), el("i"));
  bubble.append(dots);
  return bubble;
}

// The box in the bottom bar. While connecting, or after the other person left, it takes the place of the message box.
function drawState(s, isLive) {
  const box = $("anon-state");
  const key = !isLive ? (s.status === "archived" ? "archived" : "ended") : s.gone ? "left" : s.here ? "" : "connecting";
  if (!key) { box.hidden = true; box.dataset.state = ""; return; }
  box.hidden = false;
  if (box.dataset.state === key) return; // already showing it, so the dots keep moving smoothly
  box.dataset.state = key;
  box.classList.toggle("left", key === "left");
  box.classList.toggle("compact", !isLive);
  if (!isLive) return box.replaceChildren(el("span", "anon-state-sub", key === "archived" ? "This chat is archived" : "This chat has ended"));
  const iconHolder = el("span", "anon-state-icon"), title = el("b", "anon-state-title"), sub = el("span", "anon-state-sub");
  iconHolder.setAttribute("aria-hidden", "true");
  iconHolder.innerHTML = icon("user");
  if (key === "left") {
    title.textContent = "The other person left";
    sub.textContent = "Open the + menu on the left to find someone else.";
  } else {
    const dots = el("span", "anon-dots");
    dots.setAttribute("aria-hidden", "true");
    dots.append(el("i"), el("i"), el("i"));
    title.append("Connecting", dots);
    sub.textContent = "Waiting for the other person to join.";
  }
  box.replaceChildren(iconHolder, title, sub);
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
  s.rejectedByMe = false;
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
// Reject: the other person is told FIRST (the live channel is fast) and the screen changes at once.
// The database is updated in the background, so nobody waits for it.
function reject(s) {
  if (live(s)) {
    if (channel) quiet(channel.send({ type: "broadcast", event: "rejected", payload: {} }));
    s.request = "rejected";
    s.rejectedByMe = true;
    save();
    drawRoom();
  } else { anon.sessions = anon.sessions.filter(x => x !== s); if (current === s) current = null; showStart(); }
  quiet(db.rpc("anon_reject", { p_session: s.key }).then(({ error }) => { if (error) toast(error.message); }));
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
  if (!await ask({ title: "Block this person?", text: "You will not be matched with them again.", ok: "Block", symbol: "ban", danger: true })) return;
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
  clearTimeout(typingStop); typingOn = false; typingSentAt = 0; // the message itself ends "typing…" on their side
  drawRoom();
  drawList();
};
// ---------- "typing…": sent only while you really type, at most once every 2.5 seconds ----------
function sendTyping(on) {
  const s = current;
  if (!s || !live(s) || s.gone || !s.here || !channel) return;
  if (on) {
    if (Date.now() - typingSentAt < 2500) return;
    typingSentAt = Date.now(); typingOn = true;
  } else {
    if (!typingOn) return;
    typingOn = false; typingSentAt = 0;
  }
  quiet(channel.send({ type: "broadcast", event: "typing", payload: { on } }));
}
$("anon-text").addEventListener("input", () => {
  clearTimeout(typingStop);
  if (!$("anon-text").value.trim()) return sendTyping(false);
  sendTyping(true);
  typingStop = setTimeout(() => sendTyping(false), 3000); // stopped typing for 3 seconds
});
$("anon-text").addEventListener("blur", () => sendTyping(false));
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