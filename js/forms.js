// Field checks and show/hide password, shared by login.html, profile.html and settings.html.
// Each field has data-rule="name-of-rule". The message appears under the field and says what to fix.
// These checks only help the user. Real checks must be repeated on the server later.
const RULES = {
  email: v => !v ? "Enter your NUTECH email."
    : /^[^@\s]+@nutech\.edu\.pk$/i.test(v) ? "" : "Use your university email. It must end in @nutech.edu.pk.",
  name: v => !v ? "Enter your full name."
    : /^\p{L}[\p{L} .'-]{1,59}$/u.test(v) ? "" : "Use letters only, 2 to 60 characters.",
  sid: v => !v ? "Enter your student ID."
    : /^[A-Za-z0-9\/-]{3,20}$/.test(v) ? "" : "Use 3 to 20 letters, numbers or dashes.",
  dept: v => v ? "" : "Pick your department or type it.",
  batch: v => !v ? "Enter your batch, for example 2024."
    : /^[A-Za-z0-9 -]{2,20}$/.test(v) ? "" : "Use 2 to 20 letters, numbers or dashes.",
  loginPassword: v => v ? "" : "Enter your password.",
  currentPassword: v => v ? "" : "Enter your current password.",
  newPassword: v => !v ? "Create a password." : v.length < 8 ? "Use at least 8 characters." : "",
  changedPassword: (v, input) => !v ? "Create a new password."
    : v.length < 8 ? "Use at least 8 characters."
    : v === $(input.dataset.differs).value ? "Choose a password different from your current one." : "",
  confirm: (v, input) => !v ? "Type the password again."
    : v === $(input.dataset.match).value ? "" : "The passwords do not match.",
  bio: v => v.length <= 150 ? "" : "Keep your bio to 150 characters or fewer.",
  birthdate: v => {
    if (!v) return ""; // optional
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const date = m && new Date(+m[1], +m[2] - 1, +m[3]);
    if (!date || isNaN(date) || date.getMonth() !== +m[2] - 1) return "Enter a real date.";
    if (date > new Date()) return "Your birthdate cannot be in the future.";
    return +m[1] < 1930 ? "Enter a year from 1930 onwards." : "";
  }
};

function setError(input, message) {
  const field = input.closest(".field");
  field.querySelector(".error").textContent = message;
  field.classList.toggle("invalid", !!message);
  input.setAttribute("aria-invalid", message ? "true" : "false");
}

function check(input) {
  const raw = input.value;
  const value = input.type === "password" || input.tagName === "TEXTAREA" ? raw : raw.trim();
  const message = RULES[input.dataset.rule](value, input);
  setError(input, message);
  return !message;
}

function checkForm(form) {
  const inputs = [...form.querySelectorAll("[data-rule]")];
  const results = inputs.map(check); // check every field so every message shows
  const firstBad = inputs[results.indexOf(false)];
  firstBad?.focus();
  return !firstBad;
}

function clearErrors(form) {
  form.querySelectorAll(".field.invalid").forEach(f => f.classList.remove("invalid"));
  form.querySelectorAll(".field .error").forEach(p => { p.textContent = ""; });
}

document.addEventListener("focusout", event => {
  if (event.target.matches("[data-rule]") && event.target.value !== "") check(event.target);
});
document.addEventListener("input", event => {
  const input = event.target;
  if (!input.matches("[data-rule]")) return;
  if (input.closest(".field").classList.contains("invalid")) check(input);
  // When a password changes, re-check the box that must match it.
  const confirm = input.form.querySelector(`[data-match="${input.id}"]`);
  if (confirm && confirm.value) check(confirm);
});

// ---------- Show / hide password ----------
function paintReveal(button) {
  const input = $(button.dataset.reveal);
  const shown = input.type === "text";
  button.innerHTML = icon(shown ? "eyeoff" : "eye");
  button.setAttribute("aria-label", shown ? "Hide password" : "Show password");
  button.setAttribute("aria-pressed", String(shown));
}
$$("[data-reveal]").forEach(button => {
  paintReveal(button);
  button.addEventListener("click", () => {
    const input = $(button.dataset.reveal);
    input.type = input.type === "password" ? "text" : "password";
    paintReveal(button);
  });
});
