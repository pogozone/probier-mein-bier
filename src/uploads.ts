import { mkdir, writeFile, unlink, access, statfs, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { root } from './config';
import { HttpError } from './http';

export const uploadDir = resolve(
  process.env.UPLOADS_DIR || join(root, 'uploads'),
);
export const maxImageBytes = 5 * 1024 * 1024;
export const maxBeerBody = 15 * 1024 * 1024;
const filenamePattern = /^[a-f0-9-]{36}\.jpg$/;
export async function initializeUploads() {
  await mkdir(uploadDir, { recursive: true, mode: 0o750 });
  await access(uploadDir, constants.R_OK | constants.W_OK | constants.X_OK);
}
function filePath(name: string) {
  if (!filenamePattern.test(name))
    throw new HttpError(404, 'Bild nicht gefunden.');
  return join(uploadDir, name);
}
let processing = 0;
export async function normalizedImage(value: unknown) {
  if (typeof value !== 'string')
    throw new HttpError(400, 'Ungültiges Bildformat.');
  const match =
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new HttpError(400, 'Nur JPEG, PNG und WebP sind erlaubt.');
  if (match[2].length > Math.ceil(maxImageBytes / 3) * 4) throw new HttpError(413, 'Maximal 5 MB je Bild.');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > maxImageBytes)
    throw new HttpError(413, 'Maximal 5 MB je Bild.');
  if (buffer.toString('base64') !== match[2])
    throw new HttpError(400, 'Ungültige Bilddaten.');
  if (processing >= 2) throw new HttpError(429, 'Bildverarbeitung ausgelastet. Bitte erneut versuchen.', 3);
  processing++;
  try {
    const image = sharp(buffer, {
      limitInputPixels: 40_000_000,
      failOn: 'warning',
    });
    const metadata = await image.metadata();
    if (metadata.format !== match[1] || (metadata.pages || 1) !== 1)
      throw Error();
    // Decode and re-encode, strip metadata (including GPS), normalize dimensions and format.
    return await image
      .rotate()
      .resize(1800, 1800, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .timeout({ seconds: 10 })
      .toBuffer();
  } catch {
    throw new HttpError(
      400,
      'Das Bild ist beschädigt, zu groß oder kein unterstütztes Foto.',
    );
  } finally { processing--; }
}
export async function storeImage(data: Buffer) {
  const disk = await statfs(uploadDir);
  if (disk.bavail * disk.bsize < 100 * 1024 * 1024 + data.length) throw new HttpError(507, 'Nicht ausreichend freier Bildspeicher.');
  const name = randomUUID() + '.jpg';
  await writeFile(filePath(name), data, { flag: 'wx', mode: 0o640 });
  return name;
}
export async function removeImage(name: string) {
  try {
    await unlink(filePath(name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
export async function readImage(name: string) {
  try {
    const file = await open(filePath(name), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const st = await file.stat();
      if (!st.isFile() || st.size > maxImageBytes) throw new HttpError(404, "Bild nicht gefunden.");
      return await file.readFile();
    } finally { await file.close(); }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      throw new HttpError(404, 'Bild nicht gefunden.');
    throw error;
  }
}
