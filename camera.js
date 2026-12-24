// Turns the webcam on and off, and makes small photos.

const PHOTO_SIZE = 640; // longest side, in pixels
let stream = null;

export const isOn = () => stream !== null;

export async function start(video, deviceId) {
  if (!navigator.mediaDevices) {
    throw new Error("The camera only works on an https:// address or on localhost.");
  }
  stop(video);
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId: { exact: deviceId } } : true,
      audio: false,
    });
  } catch (err) {
    const reasons = {
      NotAllowedError: "Camera access was blocked. Allow it from the icon in the address bar, then try again.",
      NotFoundError: "No camera was found. Plug one in and try again.",
      NotReadableError: "Another app is using the camera. Close it and try again.",
    };
    throw new Error(reasons[err.name] || "The camera could not start.");
  }
  video.srcObject = stream;
  return stream.getVideoTracks()[0];
}

export function stop(video) {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
}

export async function list() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === "videoinput");
}

export function photoFromVideo(video) {
  if (!isOn() || !video.videoWidth) throw new Error("Start the camera first.");
  return smallJpeg(video, video.videoWidth, video.videoHeight);
}

export async function photoFromFile(file) {
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} isn't a photo this browser can open. Try a JPG or PNG.`);
  }
  return smallJpeg(image, image.width, image.height);
}

function smallJpeg(source, width, height) {
  const scale = Math.min(1, PHOTO_SIZE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8);
}
