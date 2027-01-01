/**
 * StakeBot-X renderer bridge — shared types for Electron main/preload and the Vite renderer.
 * Keep this file free of Node/Electron imports so it can be included by the app TS project.
 */

export type StakebotxRendererSourceKind = 'none' | 'url' | 'file';

/** How the bridge chose a mount target (for debugging / UI). */
export type StakebotxRendererResolvedFrom =
  | 'env:url'
  | 'env:static'
  | 'repo-static-candidate'
  | 'dev-localhost-default'
  | 'none';

export interface StakebotxRendererProbeResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
}

/**
 * Safe, inspectable description of where the StakeBot-X UI can be loaded from.
 * Legacy shell stays default when `available` is false — consumers should fall back gracefully.
 */
export interface StakebotxRendererBridgeInfo {
  available: boolean;
  kind: StakebotxRendererSourceKind;
  /** Normalized URL for webview / BrowserView / iframe `src` (http(s) or file://). */
  mountHref: string | null;
  resolvedFrom: StakebotxRendererResolvedFrom;
  /** Short label for dev tools / UI. */
  label: string;
  /** Absolute paths that were considered (static candidates). */
  checkedPaths: string[];
  probe?: StakebotxRendererProbeResult;
}
