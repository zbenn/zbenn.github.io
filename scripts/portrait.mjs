import path from 'node:path';
import sharp from 'sharp';

export async function buildPortrait(source, assetDirectory, iconCrop) {
  const image = sharp(source).autoOrient();
  const square = size => ({ width: size, height: size, fit: 'contain', background: '#ffffff' });
  await image.clone().resize(square(256)).webp({ lossless: true })
    .toFile(path.join(assetDirectory, 'portrait.webp'));

  // Keep the full illustration on the page. Its face is legible at tab-icon sizes.
  let icon = image.clone();
  if (iconCrop) {
    const { width, height } = (await image.metadata()).autoOrient;
    const { left, top, size } = iconCrop;
    if (![left, top, size].every(value => Number.isFinite(value) && value >= 0 && value <= 1) || !size) {
      throw new Error('iconCrop expects fractional left, top and size values between 0 and 1.');
    }
    const side = Math.max(1, Math.round(Math.min(width, height) * size));
    const x = Math.round(width * left);
    const y = Math.round(height * top);
    if (x + side > width || y + side > height) throw new Error('iconCrop extends beyond the photo.');
    icon = icon.extract({ left: x, top: y, width: side, height: side });
  }
  for (const size of [32, 96]) {
    await icon.clone().resize(square(size)).flatten({ background: '#ffffff' }).png()
      .toFile(path.join(assetDirectory, `avatar-${size}.png`));
  }
}
