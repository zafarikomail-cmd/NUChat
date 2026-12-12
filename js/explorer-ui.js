// Explorer: event posters shown as a scrolling feed. Pictures only; each disappears when its event ends.
const POSTER = { maxSide: 1080, maxBytes: 250 * 1024, minLeadMs: 10 * 60 * 1000, maxLeadMs: 60 * 24 * 3600 * 1000 };
const PERSON_FRESH = 25 * 60 * 1000;  // uploader details are re-read this often (their picture links last 1 hour)
const CARD_FRESH = 40 * 60 * 1000;    // a card is rebuilt after this, so its picture link is renewed too
const STALE_AFTER = 5 * 60 * 1000;    // coming back to the tab after this long reloads the feed
let posters = [], upload = null, viewing = null, loadedAt = 0, previewUrl = "";
const people = new Map(); // uploader id -> { name, bio, photo, at }
const cards = new Map();  // post id -> { node, sig, at }  (cards are reused, so the feed does not flicker)

// ---------- Picture links are remembered ----------
// A picture link works for 1 hour. If we reuse the SAME link on the next visit, the browser already has the
// picture saved and shows it at once instead of downloading it again.
const URL_LIFE = 3600;              // seconds a picture link works
const URL_FRESH = 25 * 60 * 1000;   // a saved link is reused for this long
const urlCache = new Map();         // "bucket/path" -> { url, at }
try { for (const [key, entry] of store.getJSON("ex-urls", [])) if (entry && Date.now() - entry.at < URL_FRESH) urlCache.set(key, entry); } catch { /* ignore */ }
const saveUrls = () => store.setJSON("ex-urls", [...urlCache].filter(([, entry]) => Date.now() - entry.at < URL_FRESH));
async function signed(bucket, paths) {
  const out = new Map(), need = [];
  for (const path of new Set(paths)) {
    const hit = urlCache.get(bucket + "/" + path);
    if (hit && Date.now() - hit.at < URL_FRESH) out.set(path, hit.url); else need.push(path);
  }
  if (need.length) {
    const result = await db.storage.from(bucket).createSignedUrls(need, URL_LIFE);
    (result.data || []).forEach(item => {
      if (!item.signedUrl) return;
      out.set(item.path, item.signedUrl);
      urlCache.set(bucket + "/" + item.path, { url: item.signedUrl, at: Date.now() });
    });
    saveUrls();
  }
  return out;
}

// ---------- The last feed is saved, so the page opens with posters already on screen ----------
function saveFeed(rows) { store.setJSON("ex-feed", { rows, people: [...people] }); }
function restoreFeed() {
  const saved = store.getJSON("ex-feed", null);
  if (!saved || !Array.isArray(saved.rows)) return false;
  (saved.people || []).forEach(([id, person]) => { if (person && Date.now() - person.at < PERSON_FRESH) people.set(id, person); });
  const list = saved.rows.map(row => { const hit = urlCache.get("events/" + row.image_path); return hit ? { ...row, url: hit.url } : null; }).filter(Boolean);
  if (!list.length) return false;
  posters = list;
  draw();
  return true;
}

const inputTime = date => new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const live = () => posters.filter(p => new Date(p.ends_at) > Date.now());
const myUid = () => getProfile()?.uid;
// Newest first. If the database does not give a created time, the one ending soonest comes first.
const byNewest = (a, b) => a.created_at && b.created_at
  ? new Date(b.created_at) - new Date(a.created_at)
  : new Date(a.ends_at) - new Date(b.ends_at);

function endsIn(iso) {
  const minutes = Math.max(1, Math.round((new Date(iso) - Date.now()) / 60000));
  if (minutes < 60) return `Ends in ${minutes} min`;
  if (minutes < 1440) return `Ends in ${Math.round(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return `Ends in ${days} day${days > 1 ? "s" : ""}`;
}
const endDate = iso => new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Name, bio and picture of whoever uploaded a post.
function personOf(post) {
  if (post.author === myUid()) {
    const me = getProfile() || {};
    return { name: me.name || "You", bio: me.bio || "", photo: getPhoto(), me: true };
  }
  return people.get(post.author) || { name: post.author_name || "Student", bio: "", photo: "" };
}

// ---------- The feed ----------
function postCard(post, who, eager = false) {
  const card = el("article", "post enter");
  card.dataset.id = String(post.id);
  card.addEventListener("animationend", () => card.classList.remove("enter"), { once: true });

  const head = el("div", "post-head");
  const author = el("button", "post-author");
  author.type = "button";
  author.disabled = !!who.me; // your own name does not open a profile
  author.append(avatarEl({ photo: who.photo, label: who.name }), el("span", "", who.name));
  author.onclick = () => openProfile(post.author);
  head.append(author, el("span", "post-meta"));

  const picture = el("button", "post-picture");
  picture.type = "button";
  picture.setAttribute("aria-label", "Open poster by " + who.name);
  const image = el("img");
  image.onload = () => picture.classList.add("ready");
  image.onerror = () => picture.classList.add("broken");
  image.alt = "Event poster by " + who.name;
  image.loading = eager ? "eager" : "lazy";
  if (eager) image.fetchPriority = "high";
  image.decoding = "async";
  image.src = post.url;
  picture.append(image, el("span", "post-broken", "Picture not available"));
  picture.onclick = () => openPoster(post);

  const when = el("p", "post-when");
  when.innerHTML = icon("calendar");
  when.append(el("span", "post-date"));

  card.append(head, picture, when);
  if (post.caption) {
    const caption = el("p", "post-caption");
    caption.append(el("b", "", who.name + " "), post.caption);
    card.append(caption);
  }
  updateTimes(card, post);
  return card;
}

// The "Ends in ..." texts. Red when less than an hour is left.
function updateTimes(card, post) {
  const meta = card.querySelector(".post-meta");
  meta.textContent = endsIn(post.ends_at);
  meta.classList.toggle("soon", new Date(post.ends_at) - Date.now() < 3600 * 1000);
  card.querySelector(".post-date").textContent = "Ends " + endDate(post.ends_at);
}

const skeleton = () => {
  const node = el("div", "post skeleton");
  node.setAttribute("aria-hidden", "true");
  node.append(el("div", "sk sk-head"), el("div", "sk sk-pic"), el("div", "sk sk-line"));
  return node;
};
const showSkeleton = () => { if (!posters.length) $("feed").replaceChildren(skeleton(), skeleton()); };

function emptyState() {
  const box = el("div", "ex-empty");
  const badge = el("span", "ex-badge");
  badge.innerHTML = icon("explorer");
  const add = el("button", "primary", "Add poster");
  add.type = "button";
  add.onclick = () => $("add-poster").click();
  box.append(badge, el("h2", "", "No events right now"), el("p", "sub", "Be the first to share a poster for an upcoming event."), add);
  return box;
}

function draw() {
  const shown = live().sort(byNewest);
  const nodes = shown.map((post, index) => {
    const who = personOf(post), key = String(post.id);
    const sig = [post.image_path, who.name, who.photo, post.caption || "", post.ends_at].join("|");
    const old = cards.get(key);
    if (old && old.sig === sig && Date.now() - old.at < CARD_FRESH) { updateTimes(old.node, post); return old.node; }
    const node = postCard(post, who, index < 2);
    cards.set(key, { node, sig, at: Date.now() });
    return node;
  });
  const keep = new Set(shown.map(p => String(p.id)));
  [...cards.keys()].forEach(key => { if (!keep.has(key)) cards.delete(key); });
  $("ex-status").textContent = "";
  $("feed").replaceChildren(...(nodes.length ? nodes : [emptyState()]));
}

// Once a minute: drop finished events and refresh the "Ends in" text, without redrawing the pictures.
function tick() {
  loadRequests();
  if (!document.hidden && loadedAt && Date.now() - loadedAt > 30 * 60 * 1000) load();
  if (live().length !== cards.size) return draw();
  live().forEach(post => { const entry = cards.get(String(post.id)); if (entry) updateTimes(entry.node, post); });
}

function showProblem(text) {
  if (!posters.length) $("feed").replaceChildren();
  const retry = el("button", "link", "Try again");
  retry.type = "button";
  retry.onclick = () => { $("ex-status").textContent = ""; showSkeleton(); load(); };
  $("ex-status").replaceChildren(text + " ", retry);
}

// ---------- Loading ----------
async function loadPeople(list) {
  const stale = Date.now() - PERSON_FRESH;
  const missing = [...new Set(list.map(p => p.author))]
    .filter(id => id && id !== myUid() && !((people.get(id)?.at || 0) > stale));
  if (!missing.length) return;
  // Names and bios (a small database function, see explorer-authors.sql) and profile pictures are asked for together.
  const [info, photos] = await Promise.all([
    db.rpc("explorer_authors", { p_ids: missing }),
    signed("avatars", missing.map(id => id + ".jpg")).catch(() => new Map())
  ]);
  if (info.error) console.warn("explorer_authors:", info.error.message);
  const found = new Map((info.data || []).map(row => [row.id, row]));
  missing.forEach(id => {
    const row = found.get(id);
    const fallback = list.find(p => p.author === id)?.author_name;
    people.set(id, { name: row?.full_name || fallback || "Student", bio: row?.bio || "", photo: photos.get(id + ".jpg") || "", at: Date.now() });
  });
}

async function loadOnce() {
  try {
    const { data, error } = await db.from("event_posts").select("*").order("ends_at");
    if (error) return showProblem("Could not load events: " + error.message);
    // Poster links and uploader details are fetched at the same time, not one after the other.
    const [urls] = await Promise.all([
      data.length ? signed("events", data.map(p => p.image_path)) : new Map(),
      loadPeople(data).catch(error => console.warn("Could not load uploader details:", error))
    ]);
    posters = data.map(p => ({ ...p, url: urls.get(p.image_path) || "" })).filter(p => p.url);
    loadedAt = Date.now();
    draw();
    saveFeed(data);
  } catch (error) {
    console.error(error);
    showProblem("Could not show events: " + error.message);
  }
}

// One refresh at a time. A change that arrives during a refresh triggers one more right after it.
let loading = null, loadAgain = false;
function load() {
  if (loading) { loadAgain = true; return loading; }
  loading = (async () => { do { loadAgain = false; await loadOnce(); } while (loadAgain); })().finally(() => { loading = null; });
  return loading;
}

// Delete my own picture files that no longer belong to any poster.
async function cleanUp(uid) {
  const { data: files } = await db.storage.from("events").list(uid);
  // Ask the database again: if this fails, delete nothing.
  const { data: rows, error } = await db.from("event_posts").select("image_path").eq("author", uid);
  if (error || !rows) return;
  const keep = new Set(rows.map(p => p.image_path));
  const old = (files || []).map(f => `${uid}/${f.name}`).filter(path => !keep.has(path));
  if (old.length) await db.storage.from("events").remove(old);
}

// ---------- Uploader profile: picture, name, bio and the Request button only ----------
let profileTarget = null; // whose profile is open now

function paintProfile(uid, who, status) {
  const card = el("div", "found");
  card.append(
    avatarEl({ photo: who.photo, size: "big", label: who.name }),
    el("h3", "", who.name),
    el("p", who.bio ? "" : "muted", who.bio || "No bio yet.")
  );
  const note = { sent: "Request sent. Waiting for them to accept.", received: "They sent you a request.", connected: "You are connected." }[status];
  if (note) card.append(el("p", "muted", note));
  $("profile-body").replaceChildren(card);
  const label = { none: "Send request", sent: "Cancel request", received: "Accept request", connected: "Open chat" }[status];
  const button = $("profile-action");
  button.hidden = !label;
  button.disabled = false;
  button.textContent = label || "";
  button.onclick = () => profileAction(uid, who, status, button);
}

async function profileAction(uid, who, status, button) {
  if (status === "connected") { location.href = "chat.html"; return; }
  button.disabled = true; // one press only
  let result, next;
  if (status === "none") {
    result = await db.rpc("send_connection_request", { target: uid });
    next = result.data === "connected" ? "connected" : "sent"; // if they had asked me first, we connect at once
  } else if (status === "sent") {
    result = await db.rpc("cancel_connection_request", { target: uid });
    next = "none";
  } else {
    result = await db.rpc("accept_connection_request", { target: uid });
    next = "connected";
  }
  if (result.error) { button.disabled = false; return toast(result.error.message); }
  if (profileTarget !== uid) return; // the window was closed or changed while we waited
  paintProfile(uid, who, next);
  toast({ sent: "Request sent.", none: "Request cancelled.", connected: "You are now connected. Open Chats to talk." }[next]);
  if (status === "received" || next === "connected") loadRequests();
}

async function openProfile(uid) {
  profileTarget = uid;
  const post = posters.find(p => p.author === uid);
  const known = people.get(uid) || { name: post?.author_name || "Student", photo: "" };
  paintProfile(uid, { name: known.name, bio: "", photo: known.photo }, "loading");
  $("profile-body").querySelector(".found").append(el("p", "muted", "Loading..."));
  openDialog($("profile-dialog"));
  const { data, error } = await db.rpc("explorer_profile", { target: uid });
  if (profileTarget !== uid) return;
  const row = data?.[0];
  if (error || !row) {
    $("profile-body").replaceChildren(el("p", "muted", error ? error.message : "This profile is not available."));
    $("profile-action").hidden = true;
    return;
  }
  paintProfile(uid, { name: row.full_name, bio: row.bio || "", photo: known.photo }, row.status);
}
$("profile-dialog").addEventListener("close", () => { profileTarget = null; });

// ---------- Requests I received ----------
let incoming = [];
const requestPhotos = new Map();

const agoText = iso => {
  const minutes = Math.max(1, Math.round((Date.now() - new Date(iso)) / 60000));
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} d ago`;
};

function paintBadge() {
  $("requests-count").hidden = !incoming.length;
  $("requests-count").textContent = String(incoming.length);
}

function paintRequests() {
  const list = $("requests-list");
  if (!incoming.length) return list.replaceChildren(el("p", "sub", "No requests right now."));
  list.replaceChildren(...incoming.map(request => {
    const row = el("div", "req-row");
    const text = el("div", "req-text");
    text.append(el("b", "", request.full_name), el("small", "muted", agoText(request.created_at)));
    const accept = el("button", "primary", "Accept"), decline = el("button", "secondary", "Decline");
    accept.type = decline.type = "button";
    const answer = async (name, done) => {
      accept.disabled = decline.disabled = true;
      const { error } = await db.rpc(name, { target: request.id });
      if (error) { accept.disabled = decline.disabled = false; return toast(error.message); }
      incoming = incoming.filter(r => r.id !== request.id);
      paintBadge();
      paintRequests();
      toast(done);
    };
    accept.onclick = () => answer("accept_connection_request", "Connected. Open Chats to talk.");
    decline.onclick = () => answer("decline_connection_request", "Request declined.");
    const actions = el("div", "req-actions");
    actions.append(accept, decline);
    row.append(avatarEl({ photo: requestPhotos.get(request.id) || "", label: request.full_name }), text, actions);
    return row;
  }));
}

async function loadRequests() {
  const { data, error } = await db.rpc("my_connection_requests");
  if (error) return console.warn("my_connection_requests:", error.message);
  incoming = data || [];
  if (incoming.length) {
    const photos = await signed("avatars", incoming.map(r => r.id + ".jpg")).catch(() => new Map());
    photos.forEach((url, path) => requestPhotos.set(path.replace(/\.jpg$/, ""), url));
  }
  paintBadge();
  if ($("requests-dialog").open) paintRequests();
}
$("requests-open").onclick = () => { paintRequests(); openDialog($("requests-dialog")); loadRequests(); };

// ---------- Viewing one poster ----------
function openPoster(post) {
  viewing = post;
  $("view-image").src = post.url;
  const who = personOf(post);
  $("view-avatar").replaceChildren(avatarEl({ photo: who.photo, label: who.name }));
  $("view-name").textContent = who.name;
  $("view-caption").textContent = post.caption || "";
  $("view-caption").hidden = !post.caption;
  $("view-ends").textContent = "Ends " + new Date(post.ends_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  $("view-image").alt = "Event poster by " + who.name;
  const mine = post.author === myUid();
  $("view-report").hidden = mine;
  $("view-delete").hidden = !mine;
  $("view-dialog").showModal();
}

Object.assign(ICONS, {
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  shrink: "M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3",
  expand: "M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3",
  flag: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"
});
renderIcons($("view-dialog"));

// Full screen covers the whole viewer, so Close and Download stay on screen.
// Where the browser has no full screen (iPhone), the "fs" class fills the window instead.
const isFull = () => !!document.fullscreenElement || $("view-dialog").classList.contains("fs");
function paintFullButton() {
  const label = isFull() ? "Exit full screen" : "Full screen";
  $("view-full").innerHTML = icon(isFull() ? "shrink" : "expand");
  $("view-full").title = label;
  $("view-full").setAttribute("aria-label", label);
}
async function leaveFull() {
  $("view-dialog").classList.remove("fs");
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  paintFullButton();
}
$("view-full").onclick = async () => {
  if (isFull()) return leaveFull();
  $("view-dialog").classList.add("fs");
  await $("view-stage").requestFullscreen?.().catch(() => {});
  paintFullButton();
};
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) $("view-dialog").classList.remove("fs");
  paintFullButton();
});
$("view-close").onclick = () => $("view-dialog").close();
$("view-dialog").addEventListener("close", leaveFull);

// Fetches the picture itself and saves it as a file.
$("view-download").onclick = async () => {
  const button = $("view-download");
  button.disabled = true;
  const { data, error } = await db.storage.from("events").download(viewing.image_path);
  button.disabled = false;
  if (error) return toast("Could not download: " + error.message);
  const link = el("a");
  link.href = URL.createObjectURL(data);
  link.download = "NUChat-poster.jpg";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};
$("view-report").onclick = async () => {
  if (!await ask({ title: "Report this poster?", text: "Report it if it should not be on Explorer.", ok: "Report", symbol: "flag", danger: true })) return;
  const { error } = await db.rpc("report_event", { post: viewing.id });
  if (error) return toast(error.message);
  posters = posters.filter(p => p !== viewing);
  $("view-dialog").close();
  draw();
  toast("Reported. Thank you.");
};
$("view-delete").onclick = async () => {
  if (!viewing || viewing.author !== myUid()) return toast("Only the uploader can delete this poster.");
  if (!await ask({ title: "Delete your poster?", text: "It is removed for everyone. This cannot be undone.", ok: "Delete", symbol: "trash", danger: true })) return;
  // .select() tells us how many rows were really deleted, so we never claim a delete that did not happen.
  const removed = await db.from("event_posts").delete().eq("id", viewing.id).eq("author", myUid()).select("id");
  if (removed.error) return toast(removed.error.message);
  if (!removed.data?.length) return toast("Could not delete. Only the uploader can delete this poster.");
  await db.storage.from("events").remove([viewing.image_path]);
  posters = posters.filter(p => p !== viewing);
  $("view-dialog").close();
  draw();
  toast("Poster deleted.");
};

// ---------- Adding a poster ----------
async function shrink(file) {
  const image = await createImageBitmap(file).catch(() => { throw new Error("That picture could not be read."); });
  let scale = Math.min(1, POSTER.maxSide / Math.max(image.width, image.height)), blob;
  for (let attempt = 0; attempt < 6; attempt++) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (let quality = 0.85; quality >= 0.4; quality -= 0.15) {
      blob = await new Promise(done => canvas.toBlob(done, "image/jpeg", quality));
      if (blob.size <= POSTER.maxBytes) return blob;
    }
    scale *= 0.8;
  }
  throw new Error("This picture could not be made small enough. Try another one.");
}

const countCaption = () => { $("caption-count").textContent = `${$("poster-caption").value.length}/200`; };
$("poster-caption").addEventListener("input", countCaption);

// Quick end times: one tap fills the date box.
$$("#add-form [data-hours]").forEach(button => {
  button.onclick = () => { $("ends-at").value = inputTime(new Date(Date.now() + Number(button.dataset.hours) * 3600 * 1000)); };
});

function resetForm() {
  upload = null;
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ""; }
  $("add-form").reset();
  $("poster-preview").hidden = true;
  $("poster-size").textContent = "";
  $("add-error").textContent = "";
  $("add-post").disabled = true;
  $("add-post").textContent = "Post";
  countCaption();
  const now = Date.now();
  $("ends-at").min = inputTime(new Date(now + POSTER.minLeadMs));
  $("ends-at").max = inputTime(new Date(now + POSTER.maxLeadMs));
}

$("add-poster").onclick = () => { resetForm(); $("add-dialog").showModal(); };
$("add-cancel").onclick = () => $("add-dialog").close();
$("poster-file").onchange = async () => {
  const file = $("poster-file").files[0];
  upload = null;
  $("add-post").disabled = true;
  $("add-error").textContent = "";
  if (!file) return;
  const problem = checkPictureFile(file);
  if (problem) return $("add-error").textContent = problem;
  try {
    upload = await shrink(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(upload);
    $("poster-preview").src = previewUrl;
    $("poster-preview").hidden = false;
    $("poster-size").textContent = `Final size: ${formatBytes(upload.size)} (original ${formatBytes(file.size)}).`;
    $("add-post").disabled = false;
  } catch (error) { $("add-error").textContent = error.message; }
};
$("add-form").onsubmit = async event => {
  event.preventDefault();
  const ends = new Date($("ends-at").value), lead = ends - Date.now();
  if (!upload || isNaN(ends)) return;
  if (lead < POSTER.minLeadMs || lead > POSTER.maxLeadMs) return $("add-error").textContent = "Choose an end time between 10 minutes and 60 days from now.";
  $("add-error").textContent = "";
  $("add-post").disabled = true;
  $("add-post").textContent = "Posting...";
  const fail = message => { $("add-post").disabled = false; $("add-post").textContent = "Post"; $("add-error").textContent = message; };
  const path = `${myUid()}/${crypto.randomUUID()}.jpg`;
  const sent = await db.storage.from("events").upload(path, upload, { contentType: "image/jpeg" });
  if (sent.error) return fail(sent.error.message);
  const saved = await db.from("event_posts").insert({ image_path: path, ends_at: ends.toISOString(), caption: $("poster-caption").value.trim() || null });
  if (saved.error) {
    await db.storage.from("events").remove([path]);
    return fail(saved.error.message);
  }
  $("add-dialog").close();
  await load();
  toast("Poster added.");
  $("feed").scrollIntoView({ behavior: "smooth", block: "start" });
};

// Coming back to this tab after a while: fetch fresh posts and renew picture links.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && loadedAt && Date.now() - loadedAt > STALE_AFTER) { load(); loadRequests(); }
});

(async () => {
  if (!restoreFeed()) showSkeleton();
  loadRequests();
  await load();
  const uid = myUid();
  if (uid) cleanUp(uid);
  // New or removed posters appear at once, without a refresh.
  await db.realtime.setAuth();
  db.channel("explorer", { config: { private: true } }).on("broadcast", { event: "poster_changed" }, load).subscribe();
  setInterval(tick, 60000); // finished events drop off the screen by themselves
})();
