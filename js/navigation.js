// The narrow icon bar (left on desktop, bottom on phones). Also sends logged-out visitors to login.html.
// The bar itself is written in each page's HTML, so it shows at once with no flicker.
// This script only builds it when a page has an empty one, and warms up the other pages.
requireLogin();
if ($("rail") && !$("rail").children.length) {
  const railLink = (page, file, label) =>
    `<a href="${file}" title="${label}" aria-label="${label}" class="${document.body.dataset.page === page ? "active" : ""}"${document.body.dataset.page === page ? ' aria-current="page"' : ""}>${icon(page)}</a>`;
  $("rail").innerHTML = `<img src="assets/images/nuchat-logo.png" alt="NUChat" width="42">
    ${railLink("chats", "chat.html", "Chats")}${railLink("groups", "groups.html", "Groups")}${railLink("explorer", "explorer.html", "Explorer")}<span></span>${railLink("settings", "settings.html", "Settings")}
    <a href="profile.html" title="Profile" aria-label="Profile" class="avatar small${document.body.dataset.page === "profile" ? " active" : ""}" style="background-image:var(--me)"></a>`;
}

// Pages are fetched ahead of time, so tapping an icon opens the next page from the cache.
const warmed = new Set();
function warm(file) {
  if (!file || warmed.has(file) || file === location.pathname.split("/").pop()) return;
  warmed.add(file);
  const hint = document.createElement("link");
  hint.rel = "prefetch";
  hint.href = file;
  document.head.append(hint);
}
const railPages = () => [...document.querySelectorAll("#rail a[href$='.html']")].map(a => a.getAttribute("href"));
(window.requestIdleCallback || (fn => setTimeout(fn, 1500)))(() => railPages().forEach(warm));
document.addEventListener("pointerover", event => warm(event.target.closest?.("#rail a")?.getAttribute("href")));
document.addEventListener("touchstart", event => warm(event.target.closest?.("#rail a")?.getAttribute("href")), { passive: true });
