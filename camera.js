// Turns the webcam on and off, and makes small square photos.

const PHOTO_SIZE = 480;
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
  return squareJpeg(video, video.videoWidth, video.videoHeight);
}

export async function photoFromFile(file) {
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error("That file isn't a photo this browser can open. Try a JPG or PNG.");
  }
  return squareJpeg(image, image.width, image.height);
}

// Cuts the middle square out of a picture and shrinks it.
function squareJpeg(source, width, height) {
  const side = Math.min(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PHOTO_SIZE;
  canvas.getContext("2d").drawImage(
    source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE,
  );
  return canvas.toDataURL("image/jpeg", 0.85);
}
