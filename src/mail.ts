export function mailSettings(env: NodeJS.ProcessEnv) {
  const from = env.MAIL_FROM?.trim();
  const url = env.SMTP_URL?.trim();
  if (!from || !url || !/^[^\s@<>]+@[^\s@<>]+$/.test(from)) return null;
  try {
    const endpoint = new URL(url);
    if (
      !['smtp:', 'smtps:'].includes(endpoint.protocol) ||
      !endpoint.hostname ||
      endpoint.hash ||
      (endpoint.port && Number(endpoint.port) < 1)
    )
      return null;
    return { from, url };
  } catch {
    return null;
  }
}
