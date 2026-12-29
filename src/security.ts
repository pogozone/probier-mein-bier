import { createHash } from 'node:crypto';
import { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import { db } from './database';
import { HttpError } from './http';

const limits = db.collection<{ _id: string; n: number; expires: Date }>('limits');
const normalize = (ip: string) => ip.replace(/^::ffff:/, '');
const trusted = new Set((process.env.TRUSTED_PROXY_IPS || '').split(',').map(s => normalize(s.trim())).filter(s => isIP(s)));
export function clientIp(req: Pick<IncomingMessage, 'headers' | 'socket'>) {
  const peer = normalize(req.socket.remoteAddress || '');
  if (!trusted.has(peer)) return peer || 'unknown';
  // Walk the proxy chain from the trusted socket towards the client. Never trust a client-supplied leftmost address.
  const header = req.headers['x-forwarded-for'];
  if (typeof header !== 'string' || header.length > 1024) return peer;
  const chain = header.split(',').map(s => normalize(s.trim()));
  if (chain.some(ip => !isIP(ip))) return peer;
  return chain.reverse().find(ip => !trusted.has(ip)) || peer;
}
export async function throttle(key: string, max: number, seconds: number) {
  const window = Math.floor(Date.now() / 1000 / seconds);
  const retry = Math.max(1, (window + 1) * seconds - Math.floor(Date.now() / 1000));
  const _id = createHash('sha256').update(key + ':' + window).digest('hex');
  const update = { $inc: { n: 1 }, $setOnInsert: { expires: new Date((window + 2) * seconds * 1000) } };
  // Atomic per window, including concurrent creation of a counter.
  const result = await limits.findOneAndUpdate({ _id }, update, { upsert: true, returnDocument: 'after' })
    .catch(async e => {
      if (e?.code !== 11000) throw e;
      return limits.findOneAndUpdate({ _id }, update, { returnDocument: 'after' });
    });
  if (!result || result.n > max) throw new HttpError(429, 'Zu viele Anfragen. Bitte versuche es später erneut.', retry);
}
export function boundedText(value: unknown, max: number, label: string, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()) || /[\x00\x0b\x0c\x7f]/.test(value))
    throw new HttpError(400, label + ': Bitte gültigen Text eingeben (max. ' + max + ' Zeichen).');
  return value.trim();
}
export function literalSearch(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
