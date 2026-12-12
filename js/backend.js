// Connects accounts, NUChat ID and pictures to Supabase.
const makeClient = email => window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY,
  { auth: { storageKey: "nuchat-auth:" + email } });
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
if (!location.pathname.endsWith("login.html")) {
  const who = () => { const p = getProfile() || {}; return JSON.stringify([p.uid, p.email, p.id, p.name, p.dept, p.batch, p.bio, p.birthdate]); };
  (async () => {
    const before = who();
    try {
      if (!await loadAccount()) { endSession(); location.replace("login.html"); return; }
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
    if (!confirm("Your old ID will stop working. Get a new one?")) return;
    change.disabled = true;
    const { data, error } = await db.rpc("change_nuchat_id");
    if (error || !data) { change.disabled = false; return toast(error ? error.message : "Could not get a new ID."); }
    saveProfile({ id: data }); // show the new ID at once; the page was drawing the saved old one
    location.reload();
  };
  copyButton.after(change);
}