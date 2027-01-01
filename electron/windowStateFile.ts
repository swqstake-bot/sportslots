import fs from 'node:fs';
import path from 'node:path';
import { fitWindowState, type Box, type WindowState } from './windowState.js';

const fileIn = (dir: string) => path.join(dir, 'window-state.json');

export function readWindowState(dir: string, screens: Box[]): WindowState {
  let stored: unknown = null;
  try {
    stored = JSON.parse(fs.readFileSync(fileIn(dir), 'utf8'));
  } catch {
    /* erster Start oder beschädigte Datei */
  }
  return fitWindowState(stored, screens);
}

export function writeWindowState(dir: string, state: WindowState): void {
  try {
    fs.writeFileSync(fileIn(dir), JSON.stringify(state));
  } catch (error) {
    console.warn('Window state not saved:', error);
  }
}
