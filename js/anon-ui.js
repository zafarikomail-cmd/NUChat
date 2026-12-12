// login.html: switches between the five views and checks every form.
// Accounts, email codes and passwords are all handled by Supabase.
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
// f00000000@nutech.edu.pk -> F00000000 (the database applies the same rule)
const idFromEmail = email => /^([a-z]+\d+)@nutech\.edu\.pk$/i.exec(email.trim())?.[1].toUpperCase() || "";
const fillStudentId = () => { $("su-sid").value = idFromEmail($("su-email").value); };
$("su-email").addEventListener("input", fillStudentId);
$("su-email").addEventListener("change", fillStudentId); // browser autofill

// One press at a time.
async function busy(form, job) {
  const button = form.querySelector("button.primary");
  if (button.disabled) return;
  button.disabled = true;
  try { await job(); }
  catch (problem) { toast("Something went wrong: " + problem.message); }
  finally { button.disabled = false; }
}

async function enter() {
  await loadAccount();
  startSession();
  location.href = "chat.html";
}

$("form-login").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (!checkForm(form)) return;
  busy(form, async () => {
    const email = value(form, "email").toLowerCase();
    if ($("remember").checked) store.set("remember", email); else store.remove("remember");
    if ($("remember").checked) localStorage.setItem(keepKey(email), "1"); else localStorage.removeItem(keepKey(email));
    localStorage.removeItem("nuchat-auth:" + email); sessionStorage.removeItem("nuchat-auth:" + email);
    useAccount(email);
    const { error } = await db.auth.signInWithPassword({ email, password: form.elements.password.value });
    if (error?.code === "email_not_confirmed") { // signed up but never typed the code
      await db.auth.resend({ type: "signup", email });
      flow = { purpose: "signup", email };
      return go("verify");
    }
    if (error) { $("li-password-error").textContent = error.message; return; }
    await enter();
  });
});

$("form-signup").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (!checkForm(form)) return;
  const email = value(form, "email").toLowerCase(), sid = idFromEmail(email);
  if (!sid) {
    $("su-email-error").textContent = "Use your student email, like f00000000@nutech.edu.pk.";
    return;
  }
  busy(form, async () => {
    localStorage.removeItem(keepKey(email));
    useAccount(email);
    const { data, error } = await db.auth.signUp({ email, password: form.elements.password.value,
      options: { data: { full_name: value(form, "name"), department: value(form, "dept"), batch: value(form, "batch"), student_id: sid } } });
    if (error) { $("su-email-error").textContent = error.message; return; }
    if (data.user?.identities?.length === 0) { $("su-email-error").textContent = "This email already has an account. Log in instead."; return; }
    form.reset();
    if (data.session) return enter(); // only if "Confirm email" is switched off in Supabase
    flow = { purpose: "signup", email };
    go("verify");
  });
});

$("form-forgot").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (!checkForm(form)) return;
  const email = value(form, "email").toLowerCase();
  busy(form, async () => {
    useAccount(email);
    const { error } = await db.auth.resetPasswordForEmail(email);
    if (error) { $("fp-email-error").textContent = error.message; return; }
    flow = { purpose: "reset", email, verified: false };
    go("verify");
  });
});

$("form-verify").addEventListener("submit", event => {
  event.preventDefault();
  if (otp.code().length < 6) return otp.showError("Enter all 6 digits.");
  busy(event.target, async () => {
    const reset = flow.purpose === "reset";
    const { error } = await db.auth.verifyOtp({ email: flow.email, token: otp.code(), type: reset ? "recovery" : "email" });
    if (error) return otp.showError("That code is wrong or has expired.");
    if (reset) { flow.verified = true; return go("reset"); }
    flow = null;
    await enter();
  });
});

otp.onResend = async () => {
  if (!flow) return;
  const { error } = flow.purpose === "reset"
    ? await db.auth.resetPasswordForEmail(flow.email)
    : await db.auth.resend({ type: "signup", email: flow.email });
  toast(error ? error.message : "A new code was sent.");
};

$("form-reset").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (!checkForm(form)) return;
  busy(form, async () => {
    const { error } = await db.auth.updateUser({ password: form.elements.password.value });
    if (error) { $("rp-password-error").textContent = error.message; return; }
    await db.auth.signOut(); // every device must log in with the new password
    $("li-email").value = flow.email;
    $("li-password").value = ""; // drop the old password still in the box
    form.reset();
    flash("Password changed. Log in with your new password.");
    flow = null;
    go("login");
  });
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