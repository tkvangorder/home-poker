/** Edge length of a seat avatar texture. Seats draw it far smaller; this leaves room for HiDPI. */
export const AVATAR_TEXTURE_SIZE = 128;

/** Texture key for one version of a player's picture. A changed picture gets a new key. */
export function avatarTextureKey(userId: string, version: number): string {
  return `avatar:${userId}:${version}`;
}

/**
 * Draws a picture as a filled circle on its own canvas, centre cropped. The
 * circle is baked into the texture because Phaser masks do not apply to objects
 * inside a container, which is where a seat's avatar lives.
 * Returns null where there is no 2D canvas.
 */
export function circularAvatarCanvas(image: HTMLImageElement, size = AVATAR_TEXTURE_SIZE): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (!side) return null;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  return canvas;
}
