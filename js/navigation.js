// The narrow icon bar (left on desktop, bottom on phones). Also sends logged-out visitors to login.html.
requireLogin();
const railLink = (page, file, label) =>
  `<a href="${file}" title="${label}" aria-label="${label}" class="${document.body.dataset.page === page ? "active" : ""}"${document.body.dataset.page === page ? ' aria-current="page"' : ""}>${icon(page)}</a>`;
$("rail").innerHTML = `<img src="assets/images/nuchat-logo.png" alt="NUChat" width="42">
  ${railLink("chats", "chat.html", "Chats")}${railLink("groups", "groups.html", "Groups")}${railLink("explorer", "explorer.html", "Explorer")}<span></span>${railLink("settings", "settings.html", "Settings")}
  <a href="profile.html" title="Profile" aria-label="Profile" class="avatar small${document.body.dataset.page === "profile" ? " active" : ""}" style="background-image:var(--me)"></a>`;
