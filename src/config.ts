import { createGatewayClient } from './mail-gateway';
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
export const base = new URL(
  (env.PUBLIC_URL || 'http://127.0.0.1:' + config.port).replace(/\/+$/, '') +
    '/',
);
export const issuer = env.SEASPIDER_ISSUER || '',
  clientId = env.SEASPIDER_CLIENT_ID || '',
  secret = env.SEASPIDER_CLIENT_SECRET || '';
export const seaEnabled = !!(issuer && clientId && secret);
export const callback = new URL('api/auth/callback', base).href;
export const gateway = createGatewayClient(env);
if (!gateway && (env.MAIL_GATEWAY_URL || env.MAIL_GATEWAY_TOKEN))
  console.warn(
    'mail_disabled: MAIL_GATEWAY_URL und MAIL_GATEWAY_TOKEN prüfen.',
  );
export const mail =
  env.MAIL_GATEWAY_URL || env.MAIL_GATEWAY_TOKEN ? null : mailSettings(env);
export const mailEnabled = !!(gateway || mail);
if (
  !['http:', 'https:'].includes(base.protocol) ||
  base.search ||
  base.hash ||
  base.username ||
  base.password
)
  throw Error('PUBLIC_URL prüfen');
