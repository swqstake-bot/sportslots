/**
 * Hacksaw Play-API hinter CloudFront. Welcher Host aktiv ist, steht in
 * static-live.hacksawgaming.com/launcher/configs/<partner>.json und wechselt ohne Ankündigung
 * (24.12.2026: d1oa92ndvzdrfz → d2fguzp3744ol6). Daher Erkennung über den Pfad statt fester Subdomain.
 */
export function isHacksawCdnPlayTarget(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    /^[a-z0-9]+\.cloudfront\.net$/.test(parsed.hostname) &&
    parsed.pathname.startsWith('/api/play/')
  );
}
