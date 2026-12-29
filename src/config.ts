import { mailSettings } from './mail';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
export const root = join(__dirname, '..');
const envFile = join(root, '.env');
if (process.env.NODE_ENV !== 'test' && existsSync(envFile))
  process.loadEnvFile(envFile);
export function settings(env: NodeJS.ProcessEnv) {
  const port = Number(env.PORT ?? 3411);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('PORT muss zwischen 1 und 65535 liegen.');
  const db = env.MONGODB_DB ?? 'probier_mein_bier';
  if (!/^[a-zA-Z0-9_-]{1,63}$/.test(db))
    throw Error('Ungültiger Wert für MONGODB_DB');
  const uri = env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017';
  if (!/^mongodb(\+srv)?:\/\/.+/.test(uri))
    throw Error('Ungültige MONGODB_URI');
  const seed = env.SEED_DEMO ?? 'false';
  if (!['true', 'false'].includes(seed))
    throw Error('SEED_DEMO erwartet true oder false');
  return {
    port,
    db,
    uri,
    seed: seed === 'true',
  };
}
export const config = settings(process.env);
const env = process.env;
// Platform also uses NODE_ENV=production for local Docker instances.
export function publicUrl(env: NodeJS.ProcessEnv, port: number): URL {
  const configured = env.PUBLIC_URL?.trim();
  const url = new URL((configured || 'http://127.0.0.1:' + port).replace(/\/+$/, '') + '/');
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.search || url.hash || url.username || url.password
  )
    throw Error('PUBLIC_URL prüfen');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (env.NODE_ENV === 'production' && (!configured || (url.protocol !== 'https:' && !loopback)))
    throw Error('PUBLIC_URL muss ausdrücklich konfiguriert sein. HTTP ist nur für lokale Loopback-Adressen erlaubt; sonst ist HTTPS erforderlich.');
  return url;
}
export const base = publicUrl(env, config.port);
export const issuer = (env.SEASPIDER_ISSUER || '').trim(),
  clientId = env.SEASPIDER_CLIENT_ID || '',
  secret = env.SEASPIDER_CLIENT_SECRET || '';
// SeaSpider runs its registration portal at /register relative to the issuer.
function registrationUrl(): string | null {
  if (!issuer || !clientId || !secret) return null;
  try {
    const url = new URL(issuer);
    const testLoopback =
      env.NODE_ENV === 'test' &&
      url.protocol === 'http:' &&
      url.hostname === '127.0.0.1';
    if (
      (!testLoopback && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    url.pathname = url.pathname.replace(/\/+$/, '') + '/register';
    return url.href;
  } catch {
    return null;
  }
}
export const seaRegistrationUrl = registrationUrl();
export const seaEnabled = !!seaRegistrationUrl;
if (!seaEnabled) {
  const missing = [
    'SEASPIDER_ISSUER',
    'SEASPIDER_CLIENT_ID',
    'SEASPIDER_CLIENT_SECRET',
  ].filter((key) => !env[key]?.trim());
  console.warn(
    'seaspider_disabled: ' +
      (missing.length
        ? missing.join(', ')
        : 'Issuer muss eine HTTPS-URL sein.'),
  );
}
export const callback = new URL('api/auth/callback', base).href;
export const mail = mailSettings(env);
export const mailEnabled = !!mail;
