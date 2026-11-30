/**
 * Echte Cloudflare-Prüfseite? Seiten mit Beiträgen nie — Cloudflare bettet „challenge-platform“-Skripte auch in
 * normale Seiten ein. (Gleiche Logik im Main-Prozess: isForumChallengeHtml in electron/main.ts)
 */
export function isForumChallengeHtml(html) {
  const h = String(html || '').toLowerCase()
  if (/data-role=["']commentcontent["']|cpost_contentwrap|ipscomment_content/.test(h)) return false
  return (
    /<title>\s*(just a moment|nur einen moment|attention required)/.test(h) ||
    h.includes('_cf_chl_opt') ||
    h.includes('cf-browser-verification') ||
    h.includes('id="challenge-form"') ||
    h.includes('id="challenge-running"')
  )
}
