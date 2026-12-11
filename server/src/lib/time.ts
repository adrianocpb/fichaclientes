import { config } from '../config.js';

export const nowIso = () => new Date().toISOString();

/** Data de hoje (AAAA-MM-DD) no fuso da aplicação. */
export function todayLocal(date = new Date(), tz = config.timezone): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
