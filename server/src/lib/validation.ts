import { z } from 'zod';

export const optionalText = (max = 10_000) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : (v ?? null)),
    z.string().max(max).nullable(),
  );

export const requiredText = (max = 200) => z.string().trim().min(1, 'obrigatório').max(max);

export const optionalId = z.preprocess(
  (v) => (v === '' || v === undefined || v === null ? null : Number(v)),
  z.number().int().positive().nullable(),
);

export const bool = z.preprocess((v) => v === true || v === 1 || v === '1' || v === 'true', z.boolean());

/** Mantém apenas as chaves enviadas no corpo (atualização parcial). */
export function sentOnly<T extends object>(parsed: T, body: unknown): Partial<T> {
  const sent = body && typeof body === 'object' ? body : {};
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => k in sent)) as Partial<T>;
}
