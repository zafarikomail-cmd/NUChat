// Draws the messages of one chat. Sending and receiving are in backend-chat.js.
const dayLabel = iso => {
  const day = new Date(iso), today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
};

function renderMessages(chat) {
  const nodes = [];
  if (!chat.messages.length) nodes.push(el("div", "day-chip", "No messages yet. Say hello!"));
  let lastDay = "";
  chat.messages.forEach(m => {
    if (m.at) {
      const day = dayLabel(m.at);
      if (day !== lastDay) { nodes.push(el("div", "day-chip", day)); lastDay = day; }
    }
    const bubble = el("div", m.mine ? "bubble mine" : "bubble");
    if (m.from) bubble.append(el("b", "sender", m.from));
    bubble.append(el("span", "text", m.text));
    const meta = el("small", "meta");
    meta.append(m.time);
    if (m.mine) {
      const tick = el("span", m.sending ? "tick pending" : "tick");
      tick.innerHTML = icon(m.sending ? "clock" : "check");
      tick.title = m.sending ? "Sending" : "Sent";
      meta.append(tick);
    }
    bubble.append(meta);
    nodes.push(bubble);
  });
  $("messages").replaceChildren(...nodes);
  $("messages").scrollTop = $("messages").scrollHeight;
}