// WhatsApp-style crop step: drag to move, zoom, rotate. Resolves to a square canvas, or null on cancel.
async function cropPicture(file, host) {
  const problem = checkPictureFile(file);
  if (problem) throw new Error(problem);
  let image;
  try { image = await createImageBitmap(file); } catch { throw new Error("That picture could not be read. Try a different file."); }

  const view = el("canvas", "crop-canvas");
  view.width = view.height = 280;
  let zoom = 1, x = 0, y = 0, last = null; // x, y: centre of the crop, in picture pixels
  const side = () => Math.min(image.width, image.height) / zoom;
  const clamp = (value, max) => Math.min(Math.max(value, side() / 2), max - side() / 2);
  function draw() {
    x = clamp(x, image.width);
    y = clamp(y, image.height);
    const context = view.getContext("2d");
    context.clearRect(0, 0, 280, 280);
    context.drawImage(image, x - side() / 2, y - side() / 2, side(), side(), 0, 0, 280, 280);
    context.fillStyle = "rgba(0,0,0,.5)"; // dim everything outside the circle
    context.beginPath();
    context.rect(0, 0, 280, 280);
    context.arc(140, 140, 138, 0, Math.PI * 2, true);
    context.fill();
  }
  const centre = () => { x = image.width / 2; y = image.height / 2; draw(); };

  view.onpointerdown = event => { last = event; view.setPointerCapture(event.pointerId); };
  view.onpointerup = view.onpointercancel = () => { last = null; };
  view.onpointermove = event => {
    if (!last) return;
    const ratio = side() / view.clientWidth;
    x -= (event.clientX - last.clientX) * ratio;
    y -= (event.clientY - last.clientY) * ratio;
    last = event;
    draw();
  };

  const slider = el("input");
  Object.assign(slider, { type: "range", min: 1, max: 4, step: 0.01, value: 1 });
  slider.setAttribute("aria-label", "Zoom");
  slider.oninput = () => { zoom = Number(slider.value); draw(); };
  view.onwheel = event => {
    event.preventDefault();
    slider.value = zoom - Math.sign(event.deltaY) * 0.1;
    slider.oninput();
  };

  return new Promise(done => {
    const button = (label, cls, action) => {
      const node = el("button", cls, label);
      node.type = "button";
      node.onclick = action;
      return node;
    };
    const actions = el("div", "crop-actions");
    actions.append(
      button("Cancel", "link", () => done(null)),
      button("Rotate", "secondary", () => {
        const turned = document.createElement("canvas");
        turned.width = image.height;
        turned.height = image.width;
        const context = turned.getContext("2d");
        context.translate(turned.width, 0);
        context.rotate(Math.PI / 2);
        context.drawImage(image, 0, 0);
        image = turned;
        centre();
      }),
      button("Done", "primary", () => {
        const result = document.createElement("canvas");
        result.width = result.height = Math.max(1, Math.round(Math.min(side(), 512)));
        const context = result.getContext("2d");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, result.width, result.height);
        context.drawImage(image, x - side() / 2, y - side() / 2, side(), side(), 0, 0, result.width, result.height);
        done(result);
      }));
    host.replaceChildren(view, slider, actions);
    centre();
  });
}
