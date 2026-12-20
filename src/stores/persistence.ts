import { session, stage, accountField, deviceKey } from '../services/session.ts';
import type { z } from 'zod';

export const STORAGE_VERSION = 2;
export class PersistenceError extends Error {
  readonly code = 'STORAGE_UNAVAILABLE';
  constructor() {
    super('Браузер не смог сохранить изменения. Проверь доступ к хранилищу.');
    this.name = 'PersistenceError';
  }
}
export function unwrapStored(value: unknown): unknown {
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'version' in value &&
    'data' in value
  ) {
    const envelope = value as { version: unknown; data: unknown };
    return envelope.version === STORAGE_VERSION ? envelope.data : undefined;
  }
  return value;
}
export function readRaw(key: string): unknown {
  try {
    const field = accountField(key);
    if (field) return session.state[field];
    const raw = globalThis.localStorage?.getItem(deviceKey(key));
    return raw ? unwrapStored(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}
export function readPersisted<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  const result = schema.safeParse(readRaw(key));
  return result.success ? result.data : fallback;
}
export function emitStoreEvent(name: string, data?: unknown): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(name, { detail: data }));
}
/** User-initiated saves fail explicitly, so forms cannot claim a failed save succeeded. */
export function writePersisted<T>(
  key: string,
  schema: z.ZodType<T>,
  value: unknown,
  event?: string,
): T {
  const data = schema.parse(value);
  const field = accountField(key);
  if (field) stage(field, data);
  else
    try {
      if (!globalThis.localStorage) throw new PersistenceError();
      globalThis.localStorage.setItem(
        deviceKey(key),
        JSON.stringify({ version: STORAGE_VERSION, data }),
      );
    } catch {
      throw new PersistenceError();
    }
  emitStoreEvent('frame:storage-updated', { key });
  if (event) emitStoreEvent(event, data);
  return data;
}
