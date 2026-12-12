/** Edge length, in pixels, of an uploaded profile picture. */
export const PICTURE_SIZE = 256;

/**
 * Turns any image file the browser can read into a small square JPEG: centre
 * cropped and scaled to PICTURE_SIZE. Keeps uploads tiny and uniform, whatever
 * the player picked. Rejects when the file is not a readable image.
 */
export function squarePicture(file: Blob, size = PICTURE_SIZE): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas is not available.'));
        return;
      }
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const sx = (image.naturalWidth - side) / 2;
      const sy = (image.naturalHeight - side) / 2;
      // JPEG has no transparency: put transparent images on a dark backing.
      ctx.fillStyle = '#17100c';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be prepared.'))),
        'image/jpeg',
        0.85,
      );
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file is not an image the browser can read.'));
    };
    image.src = url;
  });
}
