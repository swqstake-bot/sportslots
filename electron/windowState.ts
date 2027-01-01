export interface Box { x: number; y: number; width: number; height: number }
export interface WindowState extends Partial<Box> { width: number; height: number; maximized: boolean }

export const MIN_WIDTH = 860;
export const MIN_HEIGHT = 600;
const FIRST_START: WindowState = { width: 1360, height: 860, maximized: false };

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Gespeicherte Lage, auf die vorhandenen Bildschirme geprüft. Ist der Bildschirm von damals weg,
 * bleibt nur die Größe: das Fenster soll nie außerhalb liegen.
 */
export function fitWindowState(stored: unknown, screens: Box[]): WindowState {
  const saved = (stored && typeof stored === 'object' ? stored : {}) as Partial<WindowState>;
  const widest = Math.max(MIN_WIDTH, ...screens.map((screen) => screen.width));
  const tallest = Math.max(MIN_HEIGHT, ...screens.map((screen) => screen.height));
  const size = {
    width: Math.round(Math.min(widest, Math.max(MIN_WIDTH, isNumber(saved.width) ? saved.width : FIRST_START.width))),
    height: Math.round(Math.min(tallest, Math.max(MIN_HEIGHT, isNumber(saved.height) ? saved.height : FIRST_START.height))),
    maximized: saved.maximized === true,
  };
  const { x, y } = saved;
  if (!isNumber(x) || !isNumber(y)) return size;
  // Die Titelleiste muss auf einem Bildschirm greifbar sein.
  const reachable = screens.some((screen) => x + size.width - 120 >= screen.x && x + 120 <= screen.x + screen.width && y >= screen.y - 10 && y + 40 <= screen.y + screen.height);
  return reachable ? { ...size, x: Math.round(x), y: Math.round(y) } : size;
}
