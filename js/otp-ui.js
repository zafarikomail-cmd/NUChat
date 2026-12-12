// The 6-digit code boxes and the "Resend code" countdown (login.html only).
// Demo only: no code is ever sent, so any 6 digits are accepted.
const otp = (() => {
  const wrap = $("otp");
  const boxes = [...wrap.querySelectorAll("input")];
  const resend = $("resend");
  let seconds = 0;
  let timer = null;

  boxes.forEach((box, i) => {
    box.addEventListener("input", () => {
      box.value = box.value.replace(/\D/g, "").slice(-1);
      wrap.classList.remove("invalid");
      $("otp-error").textContent = "";
      if (box.value) boxes[i + 1]?.focus();
    });
    box.addEventListener("keydown", event => {
      if (event.key === "Backspace" && !box.value) boxes[i - 1]?.focus();
      if (event.key === "ArrowLeft") boxes[i - 1]?.focus();
      if (event.key === "ArrowRight") boxes[i + 1]?.focus();
    });
    box.addEventListener("focus", () => box.select());
    box.addEventListener("paste", event => {
      event.preventDefault();
      const digits = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, boxes.length);
      boxes.forEach((b, n) => { b.value = digits[n] || ""; });
      boxes[Math.min(digits.length, boxes.length - 1)].focus();
    });
  });

  function paint() {
    resend.disabled = seconds > 0;
    resend.textContent = seconds > 0 ? `Resend code in ${seconds}s` : "Resend code";
  }

  const api = {
    code: () => boxes.map(b => b.value).join(""),
    clear() { boxes.forEach(b => { b.value = ""; }); wrap.classList.remove("invalid"); $("otp-error").textContent = ""; },
    focus: () => boxes[0].focus(),
    showError(message) { wrap.classList.add("invalid"); $("otp-error").textContent = message; },
    startTimer() {
      clearInterval(timer);
      seconds = 60;
      paint();
      timer = setInterval(() => {
        seconds = Math.max(0, seconds - 1);
        paint();
        if (!seconds) clearInterval(timer);
      }, 1000);
    },
    stopTimer() { clearInterval(timer); }
  };

  resend.addEventListener("click", () => {
    api.clear();
    api.startTimer();
    api.focus();
    toast("Demo only: no code was sent.");
  });
  return api;
})();
