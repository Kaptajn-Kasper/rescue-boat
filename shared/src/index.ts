/** The API, described once: the server validates with these schemas, and the app uses their types. */
import { Type } from 'typebox';

export const Health = Type.Object({ status: Type.Literal('ok') });

/** Every answer that isn't a success. */
export const ERROR_CODES = ['bad-request', 'internal', 'not-found'] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export interface ApiErrorBody {
  error: ErrorCode;
}
