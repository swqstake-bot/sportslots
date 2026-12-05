/** Opens an http(s) link in the system browser (main process checks the URL again). */
export function openExternalUrl(url: string): void {
  if (!/^https?:\/\//i.test(String(url || ''))) return;
  window.electronAPI?.invoke('open-external', url).catch(() => {});
}
