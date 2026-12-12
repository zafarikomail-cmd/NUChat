// Settings page. Demo only: choices are saved in this browser and change what the screens show.
// Real privacy and security rules must be enforced by a server later.
const SECTIONS = { account: "Account", privacy: "Privacy", notifications: "Notifications", appearance: "Appearance", security: "Security", actions: "Account actions" };
const isNarrow = () => matchMedia("(max-width: 720px)").matches;
const settingsNow = () => getSettings();

// ---------- Sections (a list on the left, one section on the right) ----------
function openSection(name) {
  document.body.classList.add("open");
  $$("[data-section]").forEach(node => {
    if (node.tagName === "SECTION") node.hidden = node.dataset.section !== name;
    else node.classList.toggle("active", node.dataset.section === name);
  });
  $$("#menu a").forEach(a => {
    if (a.dataset.section === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("detail-title").textContent = SECTIONS[name];
  $("detail-body").scrollTop = 0;
}

function route() {
  const name = location.hash.slice(1);
  if (SECTIONS[name]) openSection(name);
  else if (isNarrow()) document.body.classList.remove("open"); // phone: show the list first
  else openSection("account");
}
window.addEventListener("hashchange", route);
matchMedia("(max-width: 720px)").addEventListener("change", route);
$("back").onclick = () => {
  history.replaceState(null, "", location.pathname + location.search);
  document.body.classList.remove("open");
  $$("#menu a").forEach(a => { a.classList.remove("active"); a.removeAttribute("aria-current"); });
};

// ---------- Account ----------
function renderAccount() {
  const profile = getProfile();
  $("me-avatar").replaceChildren(avatarEl({ photo: getPhoto(), label: "Your profile picture" }));
  $("me-name").textContent = profile.name;
  $("a-name").textContent = profile.name;
  $("a-sid").textContent = profile.sid;
  $("a-dept").textContent = profile.dept;
  $("a-batch").textContent = profile.batch;
  $("a-email").textContent = profile.email;
  $("a-id").textContent = profile.id;
  $("a-created").textContent = new Date(profile.created).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}
$("a-copy").onclick = async () => {
  const ok = await copyText(getProfile().id);
  toast(ok ? "NUChat ID copied" : "Copy failed. Select the ID instead.");
  if (!ok) return;
  $("a-copy-label").textContent = "Copied";
  setTimeout(() => { $("a-copy-label").textContent = "Copy ID"; }, 2000);
};

// ---------- Privacy ----------
const PRIVACY_ITEMS = [
  { key: "photo", label: "Profile picture", now: { everyone: "Everyone can see your profile picture.", contacts: "Only your contacts can see your profile picture. Everyone else sees the default picture.", nobody: "Nobody can see your profile picture. Everyone sees the default picture." } },
  { key: "bio", label: "Bio", now: { everyone: "Everyone can read your bio.", contacts: "Only your contacts can read your bio.", nobody: "Nobody can read your bio." } },
  { key: "birthdate", label: "Birthdate", now: { everyone: "Everyone can see your birthdate.", contacts: "Only your contacts can see your birthdate.", nobody: "Nobody can see your birthdate." } },
  { key: "online", label: "Online status", now: { everyone: "Everyone can see the green dot when you are online.", contacts: "Only your contacts see the green dot when you are online.", nobody: "Nobody sees the green dot, even when you are online." } },
  { key: "lastSeen", label: "Last seen", now: { everyone: "Everyone can see when you were last online.", contacts: "Only your contacts can see when you were last online.", nobody: "Nobody can see when you were last online." } }
];

function renderPrivacy() {
  const current = settingsNow().privacy;
  $("privacy-list").replaceChildren(...PRIVACY_ITEMS.map(item => {
    const row = el("div", "set-row");
    const text = el("div", "txt");
    const label = el("b", "", item.label);
    label.id = `pv-${item.key}`;
    const now = el("small", "", item.now[current[item.key]]);
    now.setAttribute("aria-live", "polite");
    text.append(label, now);
    const group = el("fieldset", "segmented");
    group.setAttribute("aria-labelledby", label.id);
    LEVELS.forEach(level => {
      const choice = el("label");
      const radio = el("input");
      radio.type = "radio";
      radio.name = `privacy-${item.key}`;
      radio.value = level.value;
      radio.checked = current[item.key] === level.value;
      radio.onchange = () => {
        saveSettings({ privacy: { ...settingsNow().privacy, [item.key]: level.value } });
        now.textContent = item.now[level.value];
        toast(`${item.label}: ${level.label}`);
      };
      choice.append(radio, el("span", "", level.label));
      group.append(choice);
    });
    row.append(text, group);
    return row;
  }));
}

// ---------- Notifications ----------
function beep() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return false;
  const ctx = new Audio();
  [660, 880].forEach((hz, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.14);
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.14 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.14 + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + i * 0.14);
    osc.stop(ctx.currentTime + i * 0.14 + 0.13);
  });
  setTimeout(() => ctx.close(), 600);
  return true;
}

function banner(title, text) {
  $$(".banner").forEach(b => b.remove());
  const node = el("div", "banner");
  node.setAttribute("role", "status");
  const words = el("div", "grow");
  words.append(el("b", "", title), el("small", "", text));
  node.append(avatarEl({ photo: STUDENTS[0].photo, label: title }), words);
  document.body.append(node);
  setTimeout(() => node.remove(), 4000);
}

function renderNotifications() {
  const notify = settingsNow().notify;
  $$("[data-notify]").forEach(box => {
    box.checked = notify[box.dataset.notify];
    box.onchange = () => {
      saveSettings({ notify: { ...settingsNow().notify, [box.dataset.notify]: box.checked } });
    };
  });
  $$("[data-try]").forEach(button => {
    button.onclick = () => {
      const kind = button.dataset.try;
      const notify = settingsNow().notify;
      if (kind === "sound") {
        if (!notify.sound) return toast("Sound is off, so no sound was played.");
        return beep() ? toast("Played the notification sound") : toast("This browser cannot play sounds.");
      }
      if (!notify[kind]) return toast(kind === "messages" ? "Message notifications are off, so no alert was shown." : "Group notifications are off, so no alert was shown.");
      if (kind === "messages") banner("Ayesha Khan", "Are you coming to the lab? (sample alert)");
      else banner("NUTECH General", "Bilal: Not yet. (sample alert)");
      if (notify.sound) beep();
    };
  });
}

// ---------- Appearance ----------
function renderAppearance() {
  $$("input[name=theme]").forEach(radio => {
    radio.checked = radio.value === settingsNow().theme;
    radio.onchange = () => { saveSettings({ theme: radio.value }); toast(radio.value === "dark" ? "Dark mode on" : "Light mode on"); };
  });
}

// ---------- Security: blocked students ----------
function renderBlocked() {
  const ids = settingsNow().blocked;
  const box = $("blocked-list");
  if (!ids.length) {
    box.replaceChildren(el("p", "block-intro", "You have not blocked anyone. To block a student, open the chat, choose the three dots, then Block."));
    return;
  }
  box.replaceChildren(...ids.map(id => {
    const student = studentById(id);
    const row = el("div", "member");
    const text = el("span", "grow");
    text.append(el("b", "", student ? student.name : "Unknown student"), el("small", "", student ? student.dept : "NUChat ID " + id));
    const unblock = el("button", "secondary", "Unblock");
    unblock.type = "button";
    unblock.onclick = () => { setBlocked(id, false); renderBlocked(); toast(`${student ? student.name : "Student"} is unblocked.`); };
    row.append(avatarEl({ photo: student ? publicView(student, "stranger").photo : "", label: student ? student.name : "Student" }), text, unblock);
    return row;
  }));
}

// ---------- Dialogs: change password, log out, delete ----------
$$("[data-open]").forEach(button => {
  button.onclick = () => {
    const dialog = $(button.dataset.open);
    if (dialog.id === "pw-dialog") { $("pw-form").reset(); clearErrors($("pw-form")); }
    if (dialog.id === "delete-dialog") { $("delete-form").reset(); $("delete-confirm").disabled = true; }
    openDialog(dialog);
  };
});

$("pw-form").onsubmit = event => {
  event.preventDefault();
  if (!checkForm(event.target)) return;
  // Nothing is stored. There is no server to change the password on.
  $("pw-dialog").close();
  toast("Demo only: your password was not changed.");
};

$("logout-confirm").onclick = async () => { await db.auth.signOut({ scope: "local" }); endSession(); location.href = "login.html"; };

$("delete-word").oninput = () => { $("delete-confirm").disabled = $("delete-word").value.trim() !== "DELETE"; };
$("delete-form").onsubmit = event => {
  event.preventDefault();
  if ($("delete-word").value.trim() !== "DELETE") return;
  store.clearAll();
  store.set("flash", "Demo account data was cleared from this browser.");
  location.href = "login.html";
};

// ---------- Start ----------
renderAccount();
renderPrivacy();
renderNotifications();
renderAppearance();
renderBlocked();
route();
