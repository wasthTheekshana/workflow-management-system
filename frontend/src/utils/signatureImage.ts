// The server accepts pictures up to 300 KB; a data URL is a third longer.
const MAX_LENGTH = 390_000;
const EDGE = 8;

export const PAD = { width: 900, height: 300 };

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  // Null only when the browser cannot draw at all.
  return { canvas, context: canvas.getContext('2d', { willReadFrequently: true })! };
}

// The part of the canvas with ink on it as a PNG, or null when it is empty.
export function exportInk(source: HTMLCanvasElement): string | null {
  const { width, height } = source;
  const { data } = source.getContext('2d')!.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return null;
  const from = { x: Math.max(0, left - EDGE), y: Math.max(0, top - EDGE) };
  const size = { width: Math.min(width, right + EDGE) - from.x, height: Math.min(height, bottom + EDGE) - from.y };
  for (let scale = 1; ; scale *= 0.75) {
    const { canvas, context } = newCanvas(size.width * scale, size.height * scale);
    context.drawImage(source, from.x, from.y, size.width, size.height, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/png');
    if (image.length <= MAX_LENGTH) return image;
  }
}

// Draws a photo or scan of a signature onto the pad, without the paper.
export async function drawPicture(pad: HTMLCanvasElement, file: File) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(PAD.width / picture.width, PAD.height / picture.height, 1);
  const { canvas, context } = newCanvas(picture.width * scale, picture.height * scale);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = pixels;
  for (let i = 0; i < data.length; i += 4) {
    // Dark ink stays, light paper becomes see-through, softly in between.
    const light = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    data[i + 3] = Math.round(data[i + 3] * Math.min(1, Math.max(0, (190 - light) / 60)));
  }
  context.putImageData(pixels, 0, 0);
  const target = pad.getContext('2d')!;
  target.clearRect(0, 0, pad.width, pad.height);
  target.drawImage(canvas, (pad.width - canvas.width) / 2, (pad.height - canvas.height) / 2);
}
