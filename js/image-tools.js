// Prepares a profile picture in the browser (Canvas). Nothing is uploaded.
// Square crop from the centre, then shrink until it is about 200 KB or less when that is possible.
const PICTURE = {
  maxOriginal: 5 * 1024 * 1024,
  target: 200 * 1024,
  types: { "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WEBP" },
  extensions: /\.(jpe?g|png|webp)$/i
};

const formatBytes = bytes => bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";

function checkPictureFile(file) {
  if (!PICTURE.types[file.type] && !PICTURE.extensions.test(file.name)) return "Use a JPG, PNG or WEBP picture.";
  if (file.size > PICTURE.maxOriginal) return `That picture is ${formatBytes(file.size)}. The limit is 5 MB.`;
  return "";
}

const canvasToBlob = (canvas, quality) => new Promise(done => canvas.toBlob(done, "image/jpeg", quality));
const blobToDataUrl = blob => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result);
  reader.onerror = fail;
  reader.readAsDataURL(blob);
});

function drawSquare(image, side) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff"; // transparent PNGs become white
  context.fillRect(0, 0, side, side);
  const crop = Math.min(image.width, image.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, (image.width - crop) / 2, (image.height - crop) / 2, crop, crop, 0, 0, side, side);
  return canvas;
}

// Returns { url, bytes, side, original, underTarget }. Throws an Error with a message to show the user.
async function preparePicture(file, cropped) {
  const problem = checkPictureFile(file);
  if (problem) throw new Error(problem);
  let image;
  try { image = cropped || await createImageBitmap(file); } catch { throw new Error("That picture could not be read. Try a different file."); }
  const crop = Math.min(image.width, image.height);
  const sides = [...new Set([512, 384, 256].map(s => Math.min(s, crop)))]; // never make it bigger than the original
  let best = null;
  for (const side of sides) {
    const canvas = drawSquare(image, side);
    for (const quality of [0.9, 0.8, 0.7, 0.6, 0.5]) {
      const blob = await canvasToBlob(canvas, quality);
      best = { blob, side };
      if (blob.size <= PICTURE.target) return finish(best, file, true);
    }
  }
  return finish(best, file, false);
}

async function finish(best, file, underTarget) {
  return { url: await blobToDataUrl(best.blob), bytes: best.blob.size, side: best.side, original: file.size, name: file.name, underTarget };
}
