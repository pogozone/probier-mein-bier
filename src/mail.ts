import { readFileSync, existsSync } from 'node:fs';
const keys = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SITE_DOMAIN',
] as const;
type Fields = Partial<Record<(typeof keys)[number], string>>;

// Only a dedicated, literal SetEnv include is supported. Never execute directives.
export function apacheMail(text: string): Fields {
  const fields: Fields = {};
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const m =
      /^\s*SetEnv\s+(SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASS|SITE_DOMAIN)\s+(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\s"']+))\s*$/i.exec(
        line,
      );
    if (!m) throw Error('Ungültige SMTP-SetEnv-Zeile ' + (index + 1));
    const key = m[1].toUpperCase() as (typeof keys)[number];
    if (key in fields || line.includes('${'))
      throw Error(
        'Keine doppelten Einträge oder Variablen in SMTP-Zeile ' + (index + 1),
      );
    fields[key] =
      m[2] !== undefined
        ? m[2].replace(/\\(["\\])/g, '$1')
        : m[3] !== undefined
          ? m[3].replace(/\\(['\\])/g, '$1')
          : m[4];
  }
  return fields;
}
export function mailSettings(env: NodeJS.ProcessEnv) {
  const file = env.APACHE_SMTP_FILE || '/run/secrets/pmb-smtp.conf';
  const fields =
    env.APACHE_SMTP_FILE || (env.NODE_ENV !== 'test' && existsSync(file))
      ? apacheMail(readFileSync(file, 'utf8'))
      : env;
  const domain = fields.SITE_DOMAIN?.trim();
  const from =
    env.MAIL_FROM?.trim() ||
    (domain && /^[a-z0-9.-]+$/i.test(domain) ? 'noreply@' + domain : '');
  if (!fields.SMTP_HOST && fields === env && env.SMTP_URL && from)
    return { from, url: env.SMTP_URL };
  if (!fields.SMTP_HOST && fields === env) return null;
  const port = Number(fields.SMTP_PORT || 587);
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !fields.SMTP_HOST ||
    !fields.SMTP_USER ||
    !fields.SMTP_PASS ||
    !from
  ) {
    console.warn(
      'mail_disabled: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS und SITE_DOMAIN prüfen.',
    );
    return null;
  }
  return {
    from,
    options: {
      host: fields.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: fields.SMTP_USER, pass: fields.SMTP_PASS },
    },
  };
}
