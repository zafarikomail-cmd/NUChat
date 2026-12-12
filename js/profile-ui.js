// Profile page. Details and the picture are saved to the database (see backend.js).
const VISIBILITY_TEXT = { everyone: "Everyone can see", contacts: "My contacts can see", nobody: "Only you" };

function iconButton(name, label, onclick) {
  const button = el("button", "icon");
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML = icon(name);
  button.onclick = onclick;
  return button;
}

function visibilityChip(key) {
  const level = getSettings().privacy[key];
  const chip = el("a", "chip");
  chip.href = "settings.html#privacy";
  chip.title = "Change who can see this in Settings";
  chip.innerHTML = icon(level === "nobody" ? "lock" : "eye");
  chip.append(VISIBILITY_TEXT[level]);
  return chip;
}

// Fills one row: icon, small label, value (a node or text), and optional buttons on the right.
function fillRow(id, iconName, label, value, actions = []) {
  const row = $(id);
  const text = el("div", "txt");
  text.append(el("span", "k", label));
  const v = el("span", "v");
  v.append(value);
  text.append(v);
  const side = el("div", "side-actions");
  side.append(...actions);
  row.replaceChildren();
  row.insertAdjacentHTML("afterbegin", icon(iconName));
  row.append(text, side);
}

function emptyAction(text, onclick) {
  const button = el("button", "link", text);
  button.type = "button";
  button.onclick = onclick;
  return button;
}

function render() {
  const profile = getProfile();
  $("head-avatar").replaceChildren(avatarEl({ photo: getPhoto(), size: "huge", label: "Your profile picture" }));
  $("p-name").textContent = profile.name;
  $("p-sub").textContent = `${profile.dept}, batch ${profile.batch}`;
  const bio = $("p-bio");
  bio.replaceChildren();
  if (profile.bio) bio.textContent = profile.bio;
  else bio.append("No bio yet. ", emptyAction("Add a bio", () => openEdit("e-bio")));

  // About you
  const bioActions = [visibilityChip("bio")];
  if (profile.bio) bioActions.push(emptyAction("Remove", async () => { if (await saveProfileOnline({ bio: "" })) { render(); toast("Bio removed"); } }));
  bioActions.push(iconButton("edit", profile.bio ? "Edit bio" : "Add bio", () => openEdit("e-bio")));
  fillRow("row-bio", "info", "Bio", profile.bio ? profile.bio : Object.assign(el("span", "empty"), { textContent: "Not added (optional)" }), bioActions);

  const birthActions = [visibilityChip("birthdate")];
  if (profile.birthdate) birthActions.push(emptyAction("Remove", async () => { if (await saveProfileOnline({ birthdate: "" })) { render(); toast("Birthdate removed"); } }));
  birthActions.push(iconButton("edit", profile.birthdate ? "Edit birthdate" : "Add birthdate", () => openEdit("e-birth")));
  fillRow("row-birthdate", "calendar", "Birthdate", profile.birthdate ? formatDate(profile.birthdate) : Object.assign(el("span", "empty"), { textContent: "Not added (optional)" }), birthActions);

  fillRow("row-photo", "image", "Profile picture", getPhoto() ? "Your own picture" : "Default picture", [visibilityChip("photo"), iconButton("camera", "Change picture", openPhoto)]);

  // University
  fillRow("row-dept", "book", "Department", profile.dept);
  fillRow("row-batch", "groups", "Batch", profile.batch);
  fillRow("row-sid", "idcard", "Student ID", profile.sid);
  const locked = el("span", "chip");
  locked.innerHTML = icon("lock");
  locked.append("Cannot be changed here");
  fillRow("row-email", "mail", "NUTECH email", profile.email, [locked]);

  $("nuid").textContent = profile.id;
  renderPreview();
}

// ---------- "How others see you" ----------
function renderPreview() {
  const viewer = document.querySelector("input[name=viewer]:checked").value;
  const person = myPerson();
  const view = publicView(person, viewer);
  const card = el("div", "found");
  card.append(avatarEl({ photo: view.photo, online: view.dot, size: "big", label: person.name }), el("h3", "", person.name), el("p", "", person.dept));
  if (view.status) card.append(el("p", "muted", view.status));
  if (view.bio) card.append(el("p", "", view.bio));
  if (view.birthdate) card.append(el("p", "muted", "Birthdate: " + formatDate(view.birthdate)));
  $("preview-card").replaceChildren(card);
  $("preview-hidden").textContent = view.hidden.length
    ? "Not shown to this viewer: " + view.hidden.join(", ") + "."
    : "Nothing is hidden from this viewer.";
}
$$("input[name=viewer]").forEach(radio => { radio.onchange = renderPreview; });

// ---------- Copy NUChat ID ----------
$("copy").onclick = async () => {
  const ok = await copyText(getProfile().id);
  toast(ok ? "NUChat ID copied" : "Copy failed. Select the ID instead.");
  if (!ok) return;
  $("copy-label").textContent = "Copied";
  setTimeout(() => { $("copy-label").textContent = "Copy ID"; }, 2000);
};

// ---------- Edit profile ----------
const form = $("edit-form");
const updateCount = () => { $("bio-count").textContent = `${$("e-bio").value.length}/150`; };

function openEdit(focusId = "e-name") {
  const profile = getProfile();
  clearErrors(form);
  form.elements.name.value = profile.name;
  form.elements.batch.value = profile.batch;
  form.elements.dept.value = profile.dept;
  form.elements.email.value = profile.email;
  form.elements.bio.value = profile.bio;
  form.elements.birthdate.value = profile.birthdate;
  updateCount();
  openDialog($("edit-dialog"));
  $(focusId).focus();
}
$("edit").onclick = () => openEdit();
$("e-bio").addEventListener("input", updateCount);
$("birth-clear").onclick = () => { $("e-birth").value = ""; setError($("e-birth"), ""); $("e-birth").focus(); };
$("departments").append(...DEPARTMENTS.map(name => Object.assign(el("option"), { value: name })));

form.onsubmit = async event => {
  event.preventDefault();
  if (!checkForm(form)) return;
  const saveButton = form.querySelector("button.primary");
  saveButton.disabled = true; // a double click must not save twice
  const saved = await saveProfileOnline({
    name: form.elements.name.value.trim(),
    batch: form.elements.batch.value.trim(), dept: form.elements.dept.value.trim(),
    bio: form.elements.bio.value.trim(), birthdate: form.elements.birthdate.value
  });
  saveButton.disabled = false;
  if (!saved) return; // the message is already shown; the form stays open so nothing is lost
  $("edit-dialog").close();
  render();
  toast("Profile saved");
};

// ---------- Profile picture ----------
let pending = null; // a prepared picture that is not applied yet

function paintPhoto(note = "") {
  $("photo-preview").replaceChildren(avatarEl({ photo: pending ? pending.url : getPhoto(), size: "huge", label: "Picture preview" }));
  let info = getPhoto() ? "This is your current picture." : "You are using the default picture.";
  if (pending) {
    info = `Preview: ${formatBytes(pending.bytes)}, ${pending.side} x ${pending.side} pixels (original ${formatBytes(pending.original)}). Not applied yet.`;
    if (!pending.underTarget) info += " It is still over 200 KB at the smallest size we could make.";
  }
  $("photo-info").textContent = note || info;
  $("photo-apply").disabled = !pending;
  $("photo-remove").hidden = !getPhoto() || !!pending;
}

function openPhoto() {
  pending = null;
  $("photo-error").textContent = "";
  paintPhoto();
  openDialog($("photo-dialog"));
}
$("photo-open").onclick = $("photo-btn").onclick = openPhoto;
$("photo-choose").onclick = () => $("picture").click();

$("picture").onchange = async () => {
  const file = $("picture").files[0];
  $("picture").value = "";
  if (!file) return;
  $("photo-error").textContent = "";
  paintPhoto("Drag to move, zoom or rotate, then press Done.");
  try {
    const cropped = await cropPicture(file, $("photo-preview"));
    pending = cropped ? await preparePicture(file, cropped) : null;
    paintPhoto();
  } catch (error) {
    pending = null;
    paintPhoto();
    $("photo-error").textContent = error.message;
  }
};

$("photo-apply").onclick = () => {
  if (!setPhoto(pending.url)) {
    $("photo-error").textContent = "This browser blocked saving the picture.";
    return;
  }
  $("photo-dialog").close();
  render();
  toast("Picture updated");
};
$("photo-remove").onclick = () => {
  setPhoto("");
  $("photo-dialog").close();
  render();
  toast("Picture removed. The default picture is showing.");
};
$("photo-dialog").addEventListener("close", () => { pending = null; });

render();
if (location.hash === "#preview") $("preview").scrollIntoView();