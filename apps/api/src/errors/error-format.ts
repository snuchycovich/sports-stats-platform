import { STATUS_CODES } from "node:http";
import {
  BadRequestException,
  Catch,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Module,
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
  readonly body: ApiErrorBody | ApiConflictBody;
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
