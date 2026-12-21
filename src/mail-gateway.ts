export class MailGatewayError extends Error {
  constructor(public readonly reason: string) {
    super('mail_gateway_rejected');
  }
}
type MailMessage = { to: string; subject: string; text: string };

export function createGatewayClient(env: NodeJS.ProcessEnv) {
  const endpoint = env.MAIL_GATEWAY_URL?.trim();
  const token = env.MAIL_GATEWAY_TOKEN;
  if (!endpoint || !token || !/^[a-f0-9]{64}$/i.test(token)) return null;

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return null;

  return async (message: MailMessage): Promise<void> => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(message),
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    }).catch(() => {
      throw new MailGatewayError('unreachable');
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true || result?.code !== 'accepted') {
      const knownCodes = [
        'gateway_not_configured',
        'smtp_not_configured',
        'smtp_delivery_failed',
      ];
      const detail = knownCodes.includes(result?.code) ? ':' + result.code : '';
      throw new MailGatewayError('http_' + response.status + detail);
    }
  };
}
