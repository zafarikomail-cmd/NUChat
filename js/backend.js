// Connects accounts, NUChat ID and pictures to Supabase.
const makeClient = email => window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY,
  { auth: { storageKey: "nuchat-auth:" + email,
    storage: localStorage.getItem(keepKey(email)) ? localStorage : sessionStorage } });
let db = makeClient(tabAccount);

// Called at login: this tab now belongs to this email.
function useAccount(email) {
  sessionStorage.setItem("nuchat-who", email);
  localStorage.setItem("nuchat-who", email);
  store.prefix = prefixFor(email);
  db = makeClient(email);
}
const keepLocalPhoto = setPhoto;
const toDataUrl = blob => new Promise(done => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result);
  reader.readAsDataURL(blob);
});

async function downloadPhoto(uid) {
  const { data } = await db.storage.from("avatars").download(uid + ".jpg");
  return data ? toDataUrl(data) : "";
}

// My own picture is checked online at most every 5 minutes (it is also kept in this browser).
const MY_PHOTO_FRESH = 5 * 60 * 1000;
const ACCOUNT_FRESH = 2 * 60 * 1000; // profile details are re-read from the server at most this often

// Copies the signed-in student's real details into the page's local storage.
// The three network calls (profile, private details, picture) now run together, not one after another.
async function loadAccount() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return null;
  const uid = session.user.id;
  const photoIsFresh = Date.now() - Number(store.get("photo-checked") || 0) < MY_PHOTO_FRESH;
  const [open, own, photo] = await Promise.all([
    db.from("profiles").select("*").eq("id", uid).single(),
    db.from("student_private").select("*").eq("id", uid).single(),
    photoIsFresh ? null : downloadPhoto(uid)
  ]);
  if (open.error || own.error) throw open.error || own.error;
  const email = own.data.email;
  if (getProfile()?.email !== email && !restoreAccount(email)) createProfile({ email });
  saveProfile({ uid, email, created: session.user.created_at, id: open.data.nuchat_id, name: open.data.full_name, sid: own.data.student_id,
    dept: open.data.department, batch: open.data.batch, bio: own.data.bio || "", birthdate: own.data.birthdate || "" });
  if (photo !== null) {
    keepLocalPhoto(photo);
    store.set("photo-checked", String(Date.now()));
  }
  return uid;
}

// Saves profile details to Supabase FIRST. This browser's copy changes only if the database accepted it.
async function saveProfileOnline(change) {
  const next = { ...getProfile(), ...change };
  const { error } = await db.rpc("update_my_profile", {
    p_name: next.name, p_dept: next.dept, p_batch: next.batch, p_bio: next.bio || "", p_birthdate: next.birthdate || null });
  if (error) { toast("Not saved: " + error.message); return false; }
  saveProfile(change);
  return true;
}

// Pictures also go to Supabase, so other students can see them.
setPhoto = dataUrl => {
  const ok = keepLocalPhoto(dataUrl);
  store.set("photo-checked", String(Date.now()));
  const bucket = db.storage.from("avatars"), path = getProfile().uid + ".jpg";
  (async () => {
    const result = dataUrl
      ? await bucket.upload(path, await (await fetch(dataUrl)).blob(), { upsert: true, contentType: "image/jpeg", cacheControl: "0" })
      : await bucket.remove([path]);
    if (result.error) toast("Picture not saved online: " + result.error.message);
  })();
  return ok;
};

// The page is already drawn from this browser's saved copy. We refresh quietly.
// We reload the page ONLY if the page was drawn for a different account than the real one.
if (!/\/login(\.html)?$/.test(location.pathname)) {
  const who = () => { const p = getProfile() || {}; return JSON.stringify([p.uid, p.email, p.id, p.name, p.dept, p.batch, p.bio, p.birthdate]); };
  (async () => {
    const before = who();
    try {
      // Moving between pages: the saved copy is trusted for 2 minutes, so each page opens with no extra waiting.
      // The login itself is still checked every time (it is read from this browser, not the network).
      const { data: { session } } = await db.auth.getSession();
      if (!session) { endSession(); location.replace("login.html"); return; }
      if (Date.now() - Number(store.get("account-checked") || 0) < ACCOUNT_FRESH && getProfile()?.uid === session.user.id) return;
      if (!await loadAccount()) { endSession(); location.replace("login.html"); return; }
      store.set("account-checked", String(Date.now()));
    } catch (error) { toast("Could not reach Supabase: " + error.message); return; }
    if (before !== who()) location.reload();
    else applyMyPhoto(); // same account: just update the small picture, no reload
  })();
}

// "Get a new ID": the only way the NUChat ID changes.
const copyButton = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Copy ID");
if (copyButton) {
  const change = el("button", "link", "Get a new ID");
  change.type = "button";
  change.onclick = async () => {
    if (!await ask({ title: "Get a new ID?", text: "Your old ID will stop working.", ok: "Get new ID", symbol: "hash" })) return;
    change.disabled = true;
    const { data, error } = await db.rpc("change_nuchat_id");
    if (error || !data) { change.disabled = false; return toast(error ? error.message : "Could not get a new ID."); }
    saveProfile({ id: data }); // show the new ID at once; the page was drawing the saved old one
    location.reload();
  };
  copyButton.after(change);
}
// ---------- Online and last seen: tell the server while NUChat is open on screen ----------
if (!/\/login(\.html)?$/.test(location.pathname)) {
  let tab = sessionStorage.getItem("nuchat-tab");
  if (!tab) sessionStorage.setItem("nuchat-tab", tab = crypto.randomUUID());
  let token = "", moving = false;
  const beat = async () => {
    if (document.hidden || !navigator.onLine) return;
    const { privacy } = getSettings();
    await db.rpc("presence_beat", { p_tab: tab, p_online: privacy.online, p_seen: privacy.lastSeen });
  };
  // "keepalive" lets this message leave even while the tab is closing.
  const offline = () => {
    if (!token || moving) return;
    fetch(SUPABASE_URL + "/rest/v1/rpc/presence_off", { method: "POST", keepalive: true,
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ p_tab: tab }) }).catch(() => {});
  };
  db.auth.onAuthStateChange((event, session) => { if (session) token = session.access_token; });
  db.auth.getSession().then(({ data }) => { token = data.session?.access_token || ""; if (token) beat(); });
  setInterval(beat, 15000);
  document.addEventListener("visibilitychange", () => document.hidden ? offline() : beat());
  addEventListener("online", beat);
  addEventListener("pagehide", offline);
  addEventListener("pageshow", () => { moving = false; beat(); });
  // Going to another NUChat page is not "going offline".
  document.addEventListener("click", event => {
    const link = event.target.closest("a[href]");
    if (link && link.origin === location.origin && !link.target && !event.ctrlKey && !event.metaKey) moving = true;
  });
  // A privacy change is saved on the server straight away.
  const keepLocalSettings = saveSettings;
  saveSettings = change => {
    const next = keepLocalSettings(change);
    if (change.privacy) db.rpc("presence_privacy", { p_online: next.privacy.online, p_seen: next.privacy.lastSeen }).then(() => {});
    return next;
  };
}

// ---------- New messages on pages other than Chats ----------
addEventListener("DOMContentLoaded", async () => {
  if (/\/login(\.html)?$/.test(location.pathname) || document.querySelector('script[src*="backend-chat"]')) return;
  const { data: { session } } = await db.auth.getSession();
  if (!session) return;
  const count = async () => {
    const { data, error } = await db.rpc("my_chats");
    if (!error) setUnreadTotal(data.filter(c => c.unread && !c.is_group).length);
  };
  count();
  setInterval(count, 15000);
  await db.realtime.setAuth();
  db.channel("user:" + session.user.id, { config: { private: true } })
    .on("broadcast", { event: "new_message" }, async ({ payload }) => {
      if (payload.sender_id === session.user.id) return;
      count();
      const { data } = await db.from("chat_prefs").select("*").eq("conversation_id", payload.conversation_id);
      const { notify } = getSettings();
      if (!notify.messages || data?.[0]?.muted) return;
      messagePopup({ name: payload.sender_name || "New message", text: payload.body,
        onOpen: () => { location.href = "chat.html?chat=" + encodeURIComponent(payload.conversation_id); } });
    })
    .subscribe();
});