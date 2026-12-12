// login.html: switches between the five views and checks every form.
// Demo only: nobody is really logged in, and no email is sent.
const VIEW_TITLES = { login: "Log in", signup: "Create account", verify: "Verify your email", forgot: "Forgot password", reset: "Set a new password" };
let flow = null; // { purpose: "signup" | "reset", email, data?, verified? }

// ---------- Views ----------
function go(name) { location.hash = name; }

function showView(name, moveFocus) {
  $$(".view").forEach(view => { view.hidden = view.dataset.view !== name; });
  document.title = VIEW_TITLES[name] + " | NUChat";
  $$(".view .error").forEach(p => { p.textContent = ""; });
  $$(".field.invalid").forEach(f => f.classList.remove("invalid"));
  if (name !== "verify") otp.stopTimer();
  if (name !== "login") $("flash").hidden = true;

  if (name === "verify") {
    $("title-verify").textContent = flow.purpose === "reset" ? "Enter your reset code" : "Verify your email";
    $("verify-lead").replaceChildren("Enter the 6-digit code for ", Object.assign(el("b"), { textContent: flow.email }), ".");
    otp.clear();
    otp.startTimer();
  }
  if (moveFocus) {
    const target = {
      login: "li-email", signup: "su-name", forgot: "fp-email", reset: "rp-password"
    }[name];
    if (target) $(target).focus(); else otp.focus();
  }
}

let firstRoute = true;
function route() {
  let name = location.hash.slice(1);
  if (!VIEW_TITLES[name]) name = "login";
  // Steps that need an earlier step first go back to the start.
  if (name === "verify" && !flow) name = "login";
  if (name === "reset" && !(flow && flow.purpose === "reset" && flow.verified)) name = "login";
  if (location.hash.slice(1) !== name && location.hash) { history.replaceState(null, "", "#" + name); }
  showView(name, !firstRoute);
  firstRoute = false;
}
window.addEventListener("hashchange", route);

function flash(message) {
  $("flash").textContent = message;
  $("flash").hidden = false;
}

// ---------- Forms ----------
const value = (form, name) => form.elements[name].value.trim();
const nameFromEmail = email => email.split("@")[0].split(/[._-]+/).filter(Boolean)
  .map(w => w[0].toUpperCase() + w.slice(1)).join(" ") || "Demo Student";

$("form-login").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
  if (!checkForm(form)) return;
  const email = value(form, "email").toLowerCase();
  if ($("remember").checked) store.set("remember", email); else store.remove("remember");
  useAccount(email);
  const { error } = await db.auth.signInWithPassword({ email, password: form.elements.password.value });
  if (error) { $("li-password-error").textContent = error.message; return; }
  try { await loadAccount(); } catch (problem) { $("li-password-error").textContent = problem.message; return; }
  startSession();
  location.href = "chat.html";
});

$("form-signup").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (!checkForm(form)) return;
  const data = {
    name: value(form, "name"), email: value(form, "email").toLowerCase(),
    sid: studentIdFrom(value(form, "email")), dept: value(form, "dept"), batch: value(form, "batch")
  };
  if (!data.sid) {
    $("su-email-error").textContent = "Use your student email, like f25610059@nutech.edu.pk.";
    return;
  }
  flow = { purpose: "signup", email: data.email, data };
  go("verify");
});

$("form-forgot").addEventListener("submit", event => {
  event.preventDefault();
  if (!checkForm(event.target)) return;
  flow = { purpose: "reset", email: value(event.target, "email").toLowerCase(), verified: false };
  go("verify");
});

$("form-verify").addEventListener("submit", event => {
  event.preventDefault();
  if (otp.code().length < 6) {
    otp.showError("Enter all 6 digits.");
    return;
  }
  if (flow.purpose === "signup") {
    createProfile(flow.data); // creates the account and its permanent demo NUChat ID
    endSession();
    $("li-email").value = flow.email;
    flash("Account created for this demo. Log in to continue.");
    flow = null;
    go("login");
  } else {
    flow.verified = true;
    go("reset");
  }
});

$("form-reset").addEventListener("submit", event => {
  event.preventDefault();
  if (!checkForm(event.target)) return;
  // The new password is not saved anywhere. There is no server to save it.
  $("li-email").value = flow.email;
  event.target.reset();
  flash("Password reset (demo only, nothing was changed). Log in to continue.");
  flow = null;
  go("login");
});

// ---------- Start ----------
$("departments").append(...DEPARTMENTS.map(name => Object.assign(el("option"), { value: name })));
const remembered = store.get("remember");
if (remembered) {
  $("li-email").value = remembered;
  $("remember").checked = true;
}
const message = store.get("flash");
if (message) { store.remove("flash"); flash(message); }
route();
