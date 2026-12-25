// Finds cats and dogs in a picture, using Google's free MediaPipe models.
// The models are downloaded once, then run inside the browser. No video is uploaded.

// Keep this version: newer ones (seen in 1.5.0) send usage reports to Google.
const LIBRARY = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
const MODELS = "https://storage.googleapis.com/mediapipe-models";
const FIND_MODEL = `${MODELS}/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite`;
const COMPARE_MODEL = `${MODELS}/image_embedder/mobilenet_v3_large/float32/1/mobilenet_v3_large.tflite`;
const MIN_SCORE = 0.35; // lower finds more pets, but also makes more mistakes

let loading = null;
let finder;
let comparer;

export const isLoaded = () => Boolean(finder && comparer);

export function load() {
  loading ??= loadModels().catch(() => {
    loading = null; // so the next try starts again
    throw new Error("The pet detector could not be downloaded. Check your internet connection.");
  });
  return loading;
}

// Forgets the models, so the next load makes new ones.
export function unload() {
  for (const model of [finder, comparer]) {
    try {
      model?.close();
    } catch { /* already broken */ }
  }
  finder = comparer = loading = null;
}

async function loadModels() {
  const { FilesetResolver, ObjectDetector, ImageEmbedder } = await import(`${LIBRARY}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${LIBRARY}/wasm`);
  [finder, comparer] = await Promise.all([
    ObjectDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: FIND_MODEL },
      categoryAllowlist: ["cat", "dog"],
      scoreThreshold: MIN_SCORE,
    }),
    ImageEmbedder.createFromOptions(files, {
      baseOptions: { modelAssetPath: COMPARE_MODEL },
      l2Normalize: true,
    }),
  ]);
}

// Returns [{ species, score, box }]. Boxes use 0 to 1, so they fit any video size.
export function findPets(source) {
  const width = source.videoWidth || source.width;
  const height = source.videoHeight || source.height;
  const found = finder.detect(source).detections
    .map(({ boundingBox: b, categories: [best] }) => ({
      species: best.categoryName,
      score: best.score,
      box: { x: b.originX / width, y: b.originY / height, w: b.width / width, h: b.height / height },
    }))
    .sort((a, b) => b.score - a.score);
  // One animal is sometimes reported as both a cat and a dog. Keep the surer answer.
  return found.filter((pet, i) => !found.slice(0, i).some((other) => sameness(pet.box, other.box) > 0.6));
}

// Turns a picture into a list of numbers. Similar-looking pets get similar numbers.
export function describe(picture) {
  return Float32Array.from(comparer.embed(picture).embeddings[0].floatEmbedding);
}

export function crop(source, box) {
  const width = source.videoWidth || source.width;
  const height = source.videoHeight || source.height;
  const left = Math.max(0, box.x) * width;
  const top = Math.max(0, box.y) * height;
  const w = Math.max(1, Math.min(1, box.x + box.w) * width - left);
  const h = Math.max(1, Math.min(1, box.y + box.h) * height - top);
  const scale = Math.min(1, 320 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d").drawImage(source, left, top, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Tells whether something in part of the picture moved since the look before, even if only a head.
export class Movement {
  canvas = document.createElement("canvas");
  change = null; // how much brighter or darker each point became

  look(source) {
    const { canvas } = this;
    const width = 320; // small, so that camera noise is smoothed out
    const height = Math.round(width * source.videoHeight / source.videoWidth);
    if (canvas.width !== width || canvas.height !== height) {
      Object.assign(canvas, { width, height });
      this.before = null;
    }
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    pen.imageSmoothingQuality = "high";
    pen.drawImage(source, 0, 0, width, height);
    const { data } = pen.getImageData(0, 0, width, height);
    const light = Float32Array.from({ length: width * height }, (_, i) =>
      (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3);
    const { before } = this;
    this.change = before && light.map((value, i) => value - before[i]);
    this.before = light;
  }

  isIn(box) {
    if (!this.change) return true; // nothing to compare with yet
    const { width, height } = this.canvas;
    const points = [];
    for (let y = Math.max(0, Math.floor(box.y * height)); y < Math.min(height, (box.y + box.h) * height); y++) {
      for (let x = Math.max(0, Math.floor(box.x * width)); x < Math.min(width, (box.x + box.w) * width); x++) {
        points.push(this.change[y * width + x]);
      }
    }
    // When a lamp or the camera makes everything brighter, that is not movement.
    const everywhere = points.reduce((sum, value) => sum + value, 0) / points.length;
    return points.filter((value) => Math.abs(value - everywhere) > 14).length > points.length * 0.01;
  }
}

export function shared(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// 1 means the two boxes are identical, 0 means they don't touch.
export function sameness(a, b) {
  const both = shared(a, b);
  return both / (a.w * a.h + b.w * b.h - both);
}
