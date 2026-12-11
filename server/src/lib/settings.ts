import type { DB } from '../db/connection.js';
import type { Thresholds } from './colors.js';

export const DEFAULT_SETTINGS = {
  score_green_min: '9',
  score_amber_min: '7',
  signals_amber: '1',
  signals_red: '3',
};

export type SettingKey = keyof typeof DEFAULT_SETTINGS;

export function getSettings(db: DB): Record<SettingKey, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in out) out[r.key as SettingKey] = r.value;
  return out;
}

export function getThresholds(db: DB): Thresholds {
  const s = getSettings(db);
  return {
    scoreGreenMin: Number(s.score_green_min),
    scoreAmberMin: Number(s.score_amber_min),
    signalsAmber: Number(s.signals_amber),
    signalsRed: Number(s.signals_red),
  };
}
