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
  const seed = env.SEED_DEMO ?? 'true';
  if (!['true', 'false'].includes(seed))
    throw Error('SEED_DEMO erwartet true oder false');
  return {
    port,
    db,
    uri,
    seed: seed === 'true',
    user: env.CURRENT_USER_ID || 'u1',
  };
}
export const config = settings(process.env);
