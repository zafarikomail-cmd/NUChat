// Keeps the app exactly as tall as the part of the screen the person can really see.
// iPhone Safari does not shrink the page when the keyboard opens, so the message box would hide behind it.
// This sets two CSS variables (--app-h, --app-top) that responsive.css uses on phones, and adds the
// class "kb" to <html> while a text box is being used, so the bottom icon bar steps aside.
(() => {
  const root = document.documentElement, vv = window.visualViewport;
  const mobile = matchMedia("(max-width: 768px)");
  const textual = node => !!node && (node.tagName === "TEXTAREA" || node.tagName === "SELECT"
    || (node.tagName === "INPUT" && !/^(checkbox|radio|range|button|submit|file|color)$/.test(node.type)));

  function size() {
    if (vv && mobile.matches && vv.height > 0) {
      root.style.setProperty("--app-h", vv.height + "px");
      root.style.setProperty("--app-top", vv.offsetTop + "px");
    } else {
      root.style.removeProperty("--app-h");
      root.style.removeProperty("--app-top");
    }
  }
  function typing(target) {
    root.classList.toggle("kb", mobile.matches && textual(target));
  }
  function toBottom() {
    // After the keyboard has slid up, show the newest message again.
    setTimeout(() => {
      const list = document.getElementById("messages");
      const anon = document.getElementById("anon-messages");
      [list, anon].forEach(node => { if (node && node.offsetParent) node.scrollTop = node.scrollHeight; });
    }, 320);
  }

  if (vv) { vv.addEventListener("resize", size); vv.addEventListener("scroll", size); }
  mobile.addEventListener("change", () => { size(); typing(document.activeElement); });
  document.addEventListener("focusin", event => {
    typing(event.target);
    if (event.target.matches?.("#text, #anon-text")) toBottom();
  });
  document.addEventListener("focusout", () => setTimeout(() => typing(document.activeElement), 0));
  addEventListener("orientationchange", () => setTimeout(size, 300));
  size();
})();
