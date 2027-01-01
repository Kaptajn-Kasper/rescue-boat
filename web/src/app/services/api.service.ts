import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ApiErrorBody, ErrorCode } from '@rescue-boat/shared';
import { firstValueFrom } from 'rxjs';

/** Why something didn't work. Each has a text under `ERROR` in the language files. */
export type Problem = ErrorCode | 'offline';

export class Failure extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

export const problemOf = (e: unknown): Problem => (e instanceof Failure ? e.problem : 'internal');

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  /** Throws a `Failure` when it doesn't work. */
  async send<T = void>(method: 'GET' | 'POST' | 'PUT', path: string, body?: object): Promise<T> {
    try {
      return await firstValueFrom(this.http.request<T>(method, `/api${path}`, { body }));
    } catch (e) {
      if (!(e instanceof HttpErrorResponse)) throw e;
      // Caddy answers 502 while a new version starts
      if (e.status === 0 || e.status === 502) throw new Failure('offline');
      throw new Failure((e.error as Partial<ApiErrorBody> | null)?.error ?? 'internal');
    }
  }
}
