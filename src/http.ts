import { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from './config';
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}
export function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}
type Body = Record<string, unknown> & {
  notes?: Record<string, string>;
  beerId?: string;
  requestId?: string;
  requesterId?: string;
  status?: string;
  exchangeType?: string;
};
export async function parseBody(req: IncomingMessage, maxBytes = 1000000) {
  const length = req.headers['content-length'];
  if (length && Number(length) > maxBytes) { req.resume(); throw new HttpError(413, 'Anfrage zu groß.'); }
  const type = req.headers['content-type'];
  if (type && !/^application\/json(?:\s*;|$)/i.test(type)) throw new HttpError(415, 'JSON erforderlich.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > maxBytes) {
      req.resume();
      throw new HttpError(413, 'Anfrage zu groß.');
    }
    chunks.push(part);
  }
  if (size > 0 && !type) throw new HttpError(415, 'JSON erforderlich.');
  try {
    const obj: unknown = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error();
    for (const [key, val] of Object.entries(obj)) {
      if (
        key === 'notes' &&
        val &&
        typeof val === 'object' &&
        !Array.isArray(val) &&
        Object.values(val).every((v) => typeof v === 'string')
      )
        continue;
      if (val !== null && !['string', 'number', 'boolean'].includes(typeof val))
        throw Error();
      if (
        [
          'beerId',
          'ownerId',
          'requesterId',
          'requestId',
          'reviewerId',
        ].includes(key) &&
        typeof val !== 'string'
      )
        throw Error();
    }
    return obj as Body;
  } catch {
    throw new HttpError(400, 'Ungültiges JSON oder Feldformat.');
  }
}
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.jpg': 'image/jpeg',
};
export async function serve(res: ServerResponse, url: string) {
  const file = url === '/' ? 'index.html' : url.slice(1);
  if (!/^(assets\/)?[\w.-]+$/.test(file) || !types[path.extname(file)])
    return false;
  try {
    const data = await readFile(path.join(root, 'public', file));
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] });
    res.end(data);
    return true;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR')
      return false;
    // The path is validated above and refers only to the public tree.
    console.error(JSON.stringify({ event: 'static_read_failed', asset: file, code }));
    if (code === 'EACCES' || code === 'EPERM')
      throw new HttpError(503, 'Statische Datei nicht lesbar. Dateirechte und Serverprotokoll prüfen.');
    throw e;
  }
}
