// Lets you draw the food and toilet areas on the video, and draws boxes on top of it.

const LABEL = { eat: "Food", toilet: "Toilet" };
const MIN_SIZE = 0.03; // ignore accidental clicks

// Resolves with a box, or null if the drawing was cancelled or too small.
let cancelDrawing = null;
let preview = null; // the box being drawn
let drawnAt = -Infinity;
export function draw(screen, layer, type) {
  cancelDrawing?.();
  return new Promise((resolve) => {
    let from = null;
    let box = null;
    preview = document.createElement("div");
    preview.className = `area ${type}`;

    const point = (event) => {
      const r = screen.getBoundingClientRect();
      const clamp = (n) => Math.min(1, Math.max(0, n));
      return { x: clamp((event.clientX - r.left) / r.width), y: clamp((event.clientY - r.top) / r.height) };
    };
    const down = (event) => {
      event.preventDefault();
      screen.setPointerCapture(event.pointerId);
      from = point(event);
      layer.append(preview);
    };
    const move = (event) => {
      if (!from) return;
      const to = point(event);
      box = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
      place(preview, box);
    };
    const end = (result) => {
      screen.classList.remove("drawing");
      screen.removeEventListener("pointerdown", down);
      screen.removeEventListener("pointermove", move);
      screen.removeEventListener("pointerup", up);
      screen.removeEventListener("pointercancel", cancel);
      document.removeEventListener("keydown", key);
      preview.remove();
      preview = cancelDrawing = null;
      drawnAt = performance.now();
      resolve(result);
    };
    const up = () => from && end(box && box.w >= MIN_SIZE && box.h >= MIN_SIZE ? box : null);
    const key = (event) => event.key === "Escape" && end(null);

    screen.classList.add("drawing");
    screen.addEventListener("pointerdown", down);
    screen.addEventListener("pointermove", move);
    screen.addEventListener("pointerup", up);
    screen.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", key);
    cancelDrawing = () => end(null);
  });
}

export const cancel = () => cancelDrawing?.();

// Letting go of a drawing also counts as a click, which should do nothing else.
export const isDrawing = () => cancelDrawing !== null || performance.now() - drawnAt < 500;

// Every area with the name you see: "Food", or "Food 1" and "Food 2" when there are more.
export const named = (areas) => Object.entries(areas).flatMap(([type, boxes]) =>
  boxes.map((box, i) => ({ type, box, name: boxes.length > 1 ? `${LABEL[type]} ${i + 1}` : LABEL[type] })));

// seen: [{ box, text, sure }]
export function show(layer, areas, seen) {
  layer.replaceChildren(
    ...named(areas).map(({ type, box, name }) => boxOn(`area ${type}`, name, box)),
    ...seen.map(({ box, text, sure }) => boxOn(sure ? "seen" : "seen guess", text, box)),
    ...(preview?.isConnected ? [preview] : []),
  );
}

function boxOn(className, text, box) {
  const node = document.createElement("div");
  node.className = className;
  const label = document.createElement("span");
  label.textContent = text;
  node.append(label);
  place(node, box);
  return node;
}

function place(node, box) {
  node.style.left = `${box.x * 100}%`;
  node.style.top = `${box.y * 100}%`;
  node.style.width = `${box.w * 100}%`;
  node.style.height = `${box.h * 100}%`;
}
