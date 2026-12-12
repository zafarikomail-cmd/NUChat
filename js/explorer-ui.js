// Explorer: event posters. Pictures only; each disappears when its event ends.
const POSTER = { maxSide: 1080, maxBytes: 250 * 1024, minLeadMs: 10 * 60 * 1000, maxLeadMs: 60 * 24 * 3600 * 1000 };
let posters = [], upload = null, viewing = null;

const inputTime = date => new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const live = () => posters.filter(p => new Date(p.ends_at) > Date.now());

function endsIn(iso) {
  const minutes = Math.max(1, Math.round((new Date(iso) - Date.now()) / 60000));
  if (minutes < 60) return `Ends in ${minutes} min`;
  if (minutes < 1440) return `Ends in ${Math.round(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return `Ends in ${days} day${days > 1 ? "s" : ""}`;
}

function draw() {
  const shown = live().sort((a, b) => new Date(a.ends_at) - new Date(b.ends_at)); // soonest first
  $("ex-status").textContent = shown.length ? "" : "No events right now. Add the first poster.";
  $("posters").replaceChildren(...shown.map(post => {
    const card = el("button", "poster");
    card.type = "button";
    const image = el("img");
    image.src = post.url;
    image.alt = "Event poster";
    image.loading = "lazy";
    const label = el("span");
    label.append(el("b", "", post.author_name || "Student"), el("small", "", endsIn(post.ends_at)));
    card.append(image, label);
    card.onclick = () => openPoster(post);
    return card;
  }));
}

async function load() {
  const { data, error } = await db.from("event_posts").select("*").order("ends_at");
  if (error) return $("ex-status").textContent = "Could not load events: " + error.message;
  const signed = data.length ? await db.storage.from("events").createSignedUrls(data.map(p => p.image_path), 3600) : { data: [] };
  const urls = Object.fromEntries((signed.data || []).map(item => [item.path, item.signedUrl]));
  posters = data.map(p => ({ ...p, url: urls[p.image_path] || "" })).filter(p => p.url);
  draw();
}

// Delete my own picture files that no longer belong to an active poster.
async function cleanUp(uid) {
  const { data: files } = await db.storage.from("events").list(uid);
  const keep = new Set(posters.map(p => p.image_path));
  const old = (files || []).map(f => `${uid}/${f.name}`).filter(path => !keep.has(path));
  if (old.length) await db.storage.from("events").remove(old);
}

function openPoster(post) {
  viewing = post;
  $("view-image").src = post.url;
  $("view-name").textContent = post.author_name || "Student";
  $("view-caption").textContent = post.caption || "";
  $("view-caption").hidden = !post.caption;
  $("view-ends").textContent = "Ends " + new Date(post.ends_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const mine = post.author === getProfile().uid;
  $("view-report").hidden = mine;
  $("view-delete").hidden = !mine;
  $("view-dialog").showModal();
}

$("view-close").onclick = () => $("view-dialog").close();
$("view-dialog").addEventListener("close", () => { $("view-dialog").classList.remove("fs"); if (document.fullscreenElement) document.exitFullscreen(); });
$("view-download").onclick = async () => {
  const { data, error } = await db.storage.from("events").createSignedUrl(viewing.image_path, 60, { download: "NUChat-poster.jpg" });
  if (error) return toast("Could not download: " + error.message);
  const link = el("a");
  link.href = data.signedUrl;
  link.click();
};
$("view-full").onclick = async () => {
  const dialog = $("view-dialog");
  if (document.fullscreenElement || dialog.classList.contains("fs")) {
    dialog.classList.remove("fs");
    return document.fullscreenElement && document.exitFullscreen();
  }
  try { await $("view-image").requestFullscreen(); } catch { dialog.classList.add("fs"); } // phones that block it
};
$("view-image").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else $("view-dialog").classList.remove("fs"); };
$("view-report").onclick = async () => {
  if (!confirm("Report this poster?")) return;
  const { error } = await db.rpc("report_event", { post: viewing.id });
  if (error) return toast(error.message);
  posters = posters.filter(p => p !== viewing);
  $("view-dialog").close();
  draw();
  toast("Reported. Thank you.");
};
$("view-delete").onclick = async () => {
  if (!confirm("Delete your poster?")) return;
  const removed = await db.from("event_posts").delete().eq("id", viewing.id);
  if (removed.error) return toast(removed.error.message);
  await db.storage.from("events").remove([viewing.image_path]);
  posters = posters.filter(p => p !== viewing);
  $("view-dialog").close();
  draw();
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

function resetForm() {
  upload = null;
  $("add-form").reset();
  $("poster-preview").hidden = true;
  $("poster-size").textContent = "";
  $("add-error").textContent = "";
  $("add-post").disabled = true;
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
    $("poster-preview").src = URL.createObjectURL(upload);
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
  $("add-post").disabled = true;
  const path = `${getProfile().uid}/${crypto.randomUUID()}.jpg`;
  const sent = await db.storage.from("events").upload(path, upload, { contentType: "image/jpeg" });
  if (sent.error) { $("add-post").disabled = false; return $("add-error").textContent = sent.error.message; }
  const saved = await db.from("event_posts").insert({ image_path: path, ends_at: ends.toISOString(), caption: $("poster-caption").value.trim() || null });
  if (saved.error) {
    await db.storage.from("events").remove([path]);
    $("add-post").disabled = false;
    return $("add-error").textContent = saved.error.message;
  }
  $("add-dialog").close();
  toast("Poster added.");
  load();
};

(async () => {
  await load();
  const uid = getProfile()?.uid;
  if (uid) cleanUp(uid);
  // New or removed posters appear at once, without a refresh.
  await db.realtime.setAuth();
  db.channel("explorer", { config: { private: true } }).on("broadcast", { event: "poster_changed" }, load).subscribe();
  setInterval(draw, 60000); // expired posters drop off the screen by themselves
})();
