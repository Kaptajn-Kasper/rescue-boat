import type { ErrorCode } from '@rescue-boat/shared';

/** An answer the app knows how to explain to people. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;

  constructor(statusCode: number, code: ErrorCode) {
    super(code);
    this.statusCode = statusCode;
    this.code = code;
  }
}
