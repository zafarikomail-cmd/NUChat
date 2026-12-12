// Draws the messages of one chat. Demo only: nothing is delivered to anyone.
function renderMessages(chat) {
  const nodes = [];
  if (chat.messages.length) nodes.push(el("div", "day-chip", "Today"));
  else nodes.push(el("div", "day-chip", "No messages yet. Say hello!"));
  chat.messages.forEach(m => {
    const bubble = el("div", m.mine ? "bubble mine" : "bubble");
    if (m.from) bubble.append(el("b", "sender", m.from));
    bubble.append(el("span", "text", m.text));
    const meta = el("small", "meta");
    meta.append(m.time);
    if (m.mine) {
      const tick = el("span", m.demo ? "tick pending" : "tick read");
      tick.innerHTML = icon(m.demo ? "clock" : "checks");
      tick.title = m.demo ? "Demo message, not delivered" : "Read";
      meta.append(tick);
    }
    bubble.append(meta);
    nodes.push(bubble);
  });
  $("messages").replaceChildren(...nodes);
  $("messages").scrollTop = $("messages").scrollHeight;
}

function addMessage(chat, text) {
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  chat.messages.push({ text, time, mine: true, demo: true });
  renderMessages(chat);
}
