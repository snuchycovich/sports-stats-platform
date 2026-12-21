import { STATUS_CODES } from "node:http";
import {
  BadRequestException,
  Catch,
  ConflictException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  UnprocessableEntityException,
} from "@nestjs/common";
import type {
  ArgumentsHost,
  CallHandler,
  ExceptionFilter,
  ExecutionContext,
  NestInterceptor,
} from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR, HttpAdapterHost } from "@nestjs/core";
import type { ContractIssue, ContractResult } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import { map } from "rxjs";
import type { Observable } from "rxjs";

/** Body of every API error response. See docs/adr/ADR-003-runtime-schema-library.md, decision 3. */
export type ApiErrorBody = {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly ContractIssue[];
  };
};

/**
 * Body of a stale-revision conflict: the error with the current server state.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
type ApiConflictBody = {
  readonly error: {
    readonly code: "stale_revision";
    readonly message: string;
    readonly current: PlayRevision;
  };
};

/** Body of an expired cursor: where to fetch a snapshot, and the current game revision. */
type ApiCursorExpiredBody = {
  readonly error: {
    readonly code: "cursor_expired";
    readonly message: string;
    readonly snapshot: string;
    readonly current: { readonly gameRevision: number };
  };
};

/** Body of a stale game revision conflict: the error with the current game revision. */
type ApiStaleGameRevisionBody = {
  readonly error: {
    readonly code: "stale_game_revision";
    readonly message: string;
    readonly current: { readonly gameRevision: number };
  };
};

type FailedContractResult = Extract<ContractResult<unknown>, { readonly ok: false }>;

class InvalidPayloadException extends BadRequestException {
  constructor(readonly issues: readonly ContractIssue[]) {
    super("The request payload is invalid.");
  }
}

/** Answered with 409 and the current revision; nothing was written. */
export class StaleRevisionException extends ConflictException {
  constructor(readonly current: PlayRevision) {
    super("The play has a newer revision than the expected one.");
  }
}

/** Answered with 409 and the current game revision; nothing was written. */
export class StaleGameRevisionException extends ConflictException {
  constructor(readonly currentGameRevision: number) {
    super("The game has a newer revision than the expected one.");
  }
}

/** Answered with 422; the key was already used for a request with other content. */
export class IdempotencyKeyReusedException extends UnprocessableEntityException {
  constructor() {
    super("The Idempotency-Key was already used with different content.");
  }
}

/** Answered with 400; the cursor is missing, malformed, or belongs to another game. */
export class InvalidCursorException extends BadRequestException {
  constructor() {
    super("The after cursor must be a cursor of this game, as returned by the API.");
  }
}

/**
 * Answered with 410: the server cannot serve changes from this cursor. The client fetches a
 * snapshot, then resumes from the cursor of that snapshot.
 */
export class CursorExpiredException extends GoneException {
  constructor(
    readonly snapshotPath: string,
    readonly currentGameRevision: number,
  ) {
    super("The cursor is outside the changes this server can serve; fetch a fresh snapshot.");
  }
}

/** Answered with 400; the write needs an `Idempotency-Key` so that it can be retried safely. */
export class IdempotencyKeyRequiredException extends BadRequestException {
  constructor() {
    super("The Idempotency-Key header is required.");
  }
}

/** Answered with 400; a create states the game revision the client last saw. */
export class ExpectedGameRevisionRequiredException extends BadRequestException {
  constructor() {
    super("The X-Expected-Game-Revision header is required.");
  }
}

const isFailedContractResult = (value: unknown): value is FailedContractResult =>
  typeof value === "object" &&
  value !== null &&
  "ok" in value &&
  value.ok === false &&
  "issues" in value &&
  Array.isArray(value.issues);

/** Throws a failed ContractResult as a 400 invalid_payload error; returns any other value. */
const rejectInvalidPayload = (value: unknown): unknown => {
  if (isFailedContractResult(value)) {
    throw new InvalidPayloadException(value.issues);
  }
  return value;
};

const INTERNAL_ERROR: ApiErrorBody = {
  error: { code: "internal_error", message: "An unexpected error occurred." },
};

/** Stable code from the standard reason phrase, e.g. 404 "Not Found" becomes "not_found". */
const codeOf = (status: number): string => {
  const reason = STATUS_CODES[status];
  if (reason === undefined) {
    return "http_error";
  }
  return reason
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "_")
    .replaceAll(/^_|_$/g, "");
};

type ErrorResponse = {
  readonly status: number;
  readonly body: ApiErrorBody | ApiConflictBody | ApiStaleGameRevisionBody | ApiCursorExpiredBody;
};

const toErrorResponse = (exception: unknown): ErrorResponse => {
  if (exception instanceof StaleRevisionException) {
    return {
      status: HttpStatus.CONFLICT,
      body: {
        error: { code: "stale_revision", message: exception.message, current: exception.current },
      },
    };
  }
  if (exception instanceof CursorExpiredException) {
    return {
      status: HttpStatus.GONE,
      body: {
        error: {
          code: "cursor_expired",
          message: exception.message,
          snapshot: exception.snapshotPath,
          current: { gameRevision: exception.currentGameRevision },
        },
      },
    };
  }
  if (exception instanceof InvalidCursorException) {
    return {
      status: HttpStatus.BAD_REQUEST,
      body: { error: { code: "invalid_cursor", message: exception.message } },
    };
  }
  if (exception instanceof IdempotencyKeyReusedException) {
    return {
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      body: { error: { code: "idempotency_key_reused", message: exception.message } },
    };
  }
  if (exception instanceof StaleGameRevisionException) {
    return {
      status: HttpStatus.CONFLICT,
      body: {
        error: {
          code: "stale_game_revision",
          message: exception.message,
          current: { gameRevision: exception.currentGameRevision },
        },
      },
    };
  }
  if (exception instanceof IdempotencyKeyRequiredException) {
    return {
      status: HttpStatus.BAD_REQUEST,
      body: { error: { code: "idempotency_key_required", message: exception.message } },
    };
  }
  if (exception instanceof ExpectedGameRevisionRequiredException) {
    return {
      status: HttpStatus.BAD_REQUEST,
      body: { error: { code: "expected_game_revision_required", message: exception.message } },
    };
  }
  if (exception instanceof InvalidPayloadException) {
    return {
      status: HttpStatus.BAD_REQUEST,
      body: {
        error: { code: "invalid_payload", message: exception.message, details: exception.issues },
      },
    };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return status >= HttpStatus.INTERNAL_SERVER_ERROR
      ? { status, body: INTERNAL_ERROR }
      : { status, body: { error: { code: codeOf(status), message: exception.message } } };
  }
  return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: INTERNAL_ERROR };
};

@Injectable()
class ContractResultInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map(rejectInvalidPayload));
  }
}

@Catch()
class ErrorFormatFilter implements ExceptionFilter {
  private readonly logger = new Logger("ErrorFormat");

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, body } = toErrorResponse(exception);
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }
    this.adapterHost.httpAdapter.reply(host.switchToHttp().getResponse(), body, status);
  }
}

/** Formats every error as an ApiErrorBody and answers a returned failed ContractResult with 400. */
@Module({
  providers: [
    { provide: APP_FILTER, useClass: ErrorFormatFilter },
    { provide: APP_INTERCEPTOR, useClass: ContractResultInterceptor },
  ],
})
export class ErrorFormatModule {}
