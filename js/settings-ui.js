// Settings page. Password and account deletion go to Supabase. Privacy and notification choices are saved in this browser.
const SECTIONS = { account: "Account", privacy: "Privacy", notifications: "Notifications", appearance: "Appearance", security: "Security", actions: "Account actions" };
const isNarrow = () => matchMedia("(max-width: 768px)").matches;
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
matchMedia("(max-width: 768px)").addEventListener("change", route);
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
function renderNotifications() {
  const notify = settingsNow().notify;
  $$("[data-notify]").forEach(box => {
    box.checked = notify[box.dataset.notify];
    box.onchange = () => {
      saveSettings({ notify: { ...settingsNow().notify, [box.dataset.notify]: box.checked } });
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

// ---------- Security: blocked students (kept on the server) ----------
async function renderBlocked() {
  const box = $("blocked-list");
  box.replaceChildren(el("p", "block-intro", "Loading..."));
  const { data, error } = await db.rpc("my_blocked");
  if (error) return box.replaceChildren(el("p", "block-intro", "Could not load blocked students: " + error.message));
  if (!data.length) {
    box.replaceChildren(el("p", "block-intro", "You have not blocked anyone. To block a student, open the chat, choose the three dots, then Block."));
    return;
  }
  box.replaceChildren(...data.map(student => {
    const row = el("div", "member");
    const text = el("span", "grow");
    text.append(el("b", "", student.full_name), el("small", "", student.department || ""));
    const unblock = el("button", "secondary", "Unblock");
    unblock.type = "button";
    unblock.onclick = async () => {
      unblock.disabled = true;
      const result = await db.rpc("unblock_user", { target: student.id });
      if (result.error) { unblock.disabled = false; return toast(result.error.message); }
      toast(`${student.full_name} is unblocked.`);
      renderBlocked();
    };
    row.append(avatarEl({ label: student.full_name }), text, unblock);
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

$("pw-form").onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  if (!checkForm(form)) return;
  const save = form.querySelector("button.primary");
  save.disabled = true;
  // Check the current password first, then set the new one.
  const check = await db.auth.signInWithPassword({ email: getProfile().email, password: form.elements.current.value });
  if (check.error) { save.disabled = false; return setError($("pw-current"), "Your current password is not correct."); }
  const result = await db.auth.updateUser({ password: form.elements.next.value });
  save.disabled = false;
  if (result.error) return toast(result.error.message);
  $("pw-dialog").close();
  toast("Password changed.");
};

$("logout-confirm").onclick = async () => { await db.auth.signOut({ scope: "local" }); endSession(); location.href = "login.html"; };

$("delete-word").oninput = () => { $("delete-confirm").disabled = $("delete-word").value.trim() !== "DELETE"; };
$("delete-form").onsubmit = async event => {
  event.preventDefault();
  if ($("delete-word").value.trim() !== "DELETE") return;
  $("delete-confirm").disabled = true;
  const uid = getProfile().uid;
  // Picture and poster files go first: once the account is gone, they can no longer be removed.
  try {
    await db.storage.from("avatars").remove([uid + ".jpg"]);
    const { data: files } = await db.storage.from("events").list(uid);
    if (files?.length) await db.storage.from("events").remove(files.map(f => `${uid}/${f.name}`));
  } catch { /* carry on with the account itself */ }
  const { error } = await db.rpc("delete_my_account"); // needs real-data.sql
  if (error) { $("delete-confirm").disabled = false; return toast("Could not delete: " + error.message); }
  await db.auth.signOut({ scope: "local" }).catch(() => {});
  store.clearAll();
  endSession();
  location.href = "login.html";
};

// ---------- Start ----------
renderAccount();
renderPrivacy();
renderNotifications();
renderAppearance();
renderBlocked();
route();