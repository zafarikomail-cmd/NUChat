// Everything this demo remembers lives in this browser (localStorage). Nothing is sent anywhere.
// Loaded in <head> so the saved theme is applied before the page is drawn.
// Privacy rules here only change what the screens show. A real backend must enforce them later.

const DEFAULT_PHOTO = "assets/images/default-avatar.png";

// Each tab stays on its own account. A new tab starts with the last one used.
const tabAccount = sessionStorage.getItem("nuchat-who") || localStorage.getItem("nuchat-who") || "";
if (tabAccount) sessionStorage.setItem("nuchat-who", tabAccount);
const prefixFor = email => email ? `nuchat:${email}:` : "nuchat:";

const store = {
  prefix: prefixFor(tabAccount),
  get(key) { try { return localStorage.getItem(this.prefix + key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(this.prefix + key, value); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(this.prefix + key); } catch { /* ignore */ } },
  getJSON(key, fallback) { try { const raw = this.get(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } },
  setJSON(key, value) { return this.set(key, JSON.stringify(value)); },
  clearAll() {
    try {
      Object.keys(localStorage).filter(k => k.startsWith(this.prefix)).forEach(k => localStorage.removeItem(k));
    } catch { /* ignore */ }
  }
};


// ---------- Privacy levels ----------
const LEVELS = [
  { value: "everyone", label: "Everyone" },
  { value: "contacts", label: "My contacts" },
  { value: "nobody", label: "Nobody" }
];
const levelLabel = value => (LEVELS.find(l => l.value === value) || LEVELS[0]).label;
// viewer is "contact" (someone you have chatted with) or "stranger" (anyone else).
const allowedFor = (level, viewer) => level === "everyone" || (level === "contacts" && viewer === "contact");

// ---------- Settings ----------
const DEFAULT_SETTINGS = {
  privacy: { photo: "everyone", bio: "everyone", birthdate: "contacts", online: "everyone", lastSeen: "contacts" },
  notify: { messages: true, groups: true, sound: true },
  theme: "light",
  blocked: []
};

function getSettings() {
  const saved = store.getJSON("settings", {}) || {};
  const privacy = { ...DEFAULT_SETTINGS.privacy };
  Object.keys(privacy).forEach(key => {
    const value = saved.privacy && saved.privacy[key];
    if (LEVELS.some(l => l.value === value)) privacy[key] = value;
  });
  const notify = { ...DEFAULT_SETTINGS.notify };
  Object.keys(notify).forEach(key => {
    if (saved.notify && typeof saved.notify[key] === "boolean") notify[key] = saved.notify[key];
  });
  return {
    privacy,
    notify,
    theme: saved.theme === "dark" ? "dark" : "light",
    blocked: Array.isArray(saved.blocked) ? saved.blocked.filter(id => typeof id === "string") : []
  };
}

function saveSettings(change) {
  const next = { ...getSettings(), ...change };
  store.setJSON("settings", next);
  applyTheme(next.theme);
  return next;
}

function applyTheme(theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}
applyTheme(getSettings().theme);

const isBlocked = id => getSettings().blocked.includes(id);
function setBlocked(id, blocked) {
  const list = getSettings().blocked.filter(x => x !== id);
  if (blocked) list.push(id);
  saveSettings({ blocked: list });
}

// ---------- Profile and picture ----------
const getProfile = () => store.getJSON("profile", null);

function saveProfile(change) {
  const next = { ...getProfile(), ...change };
  store.setJSON("profile", next);
  return next;
}

// Starts a brand new demo account. The NUChat ID is made once here and never edited.
// randomDemoId() comes from demo-data.js. A real backend must create and reserve IDs later.
function createProfile(data) {
  stashAccount();
  store.remove("anon");
  store.remove("settings");
  store.remove("photo");
  const profile = { id: randomDemoId(), bio: "", birthdate: "", created: new Date().toISOString(), ...data };
  store.setJSON("profile", profile);
  applyTheme(getSettings().theme);
  return profile;
}

// This browser holds one active account. Others are set aside, not deleted.
const ACCOUNT_KEYS = ["profile", "photo", "settings", "anon"];
function stashAccount() {
  const email = getProfile()?.email;
  if (email) store.setJSON("account:" + email, Object.fromEntries(ACCOUNT_KEYS.map(key => [key, store.get(key)])));
}
function restoreAccount(email) {
  const saved = store.getJSON("account:" + email, null);
  if (!saved) return false;
  stashAccount();
  ACCOUNT_KEYS.forEach(key => saved[key] ? store.set(key, saved[key]) : store.remove(key));
  applyTheme(getSettings().theme);
  return true;
}

const getPhoto = () => store.get("photo") || "";
const myPhoto = () => getPhoto() || DEFAULT_PHOTO;
function setPhoto(dataUrl) {
  const ok = dataUrl ? store.set("photo", dataUrl) : (store.remove("photo"), true);
  applyMyPhoto();
  return ok;
}
// The small picture in the side rail reads this CSS variable.
function applyMyPhoto() {
  document.documentElement.style.setProperty("--me", `url("${new URL(myPhoto(), location.href).href}")`);
}
applyMyPhoto();

// ---------- Session (demo only: there is no real login) ----------
const isLoggedIn = () => store.get("session") === "1" && !!getProfile();
const startSession = () => store.set("session", "1");
const endSession = () => store.remove("session");
function requireLogin() {
  if (!isLoggedIn()) location.replace("login.html");
}

// ---------- What other people can see ----------
// person: { name, dept, batch, bio, birthdate, photo, online, lastSeen, privacy }
function publicView(person, viewer) {
  const p = person.privacy;
  const can = {
    photo: allowedFor(p.photo, viewer),
    bio: allowedFor(p.bio, viewer),
    birthdate: allowedFor(p.birthdate, viewer),
    online: allowedFor(p.online, viewer),
    lastSeen: allowedFor(p.lastSeen, viewer)
  };
  let status = "";
  if (person.online && can.online) status = "online";
  else if (can.lastSeen && person.lastSeen) status = "last seen " + person.lastSeen;
  const hidden = [];
  if (person.photo && !can.photo) hidden.push("profile picture");
  if (person.bio && !can.bio) hidden.push("bio");
  if (person.birthdate && !can.birthdate) hidden.push("birthdate");
  if (!can.online) hidden.push("online status");
  if (!can.lastSeen) hidden.push("last seen");
  return {
    photo: can.photo && person.photo ? person.photo : "",
    bio: can.bio ? person.bio || "" : "",
    birthdate: can.birthdate ? person.birthdate || "" : "",
    dot: !!(person.online && can.online),
    status,
    hidden
  };
}

// The signed-in student, shaped like a sample student so the same rules apply.
function myPerson() {
  const profile = getProfile() || {};
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return { ...profile, photo: getPhoto(), online: true, lastSeen: "today at " + now, privacy: getSettings().privacy };
}
