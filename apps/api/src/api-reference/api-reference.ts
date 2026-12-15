import { createReadStream } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Controller, Get, Module, RequestMethod, StreamableFile } from "@nestjs/common";
import type { MiddlewareConsumer, NestModule } from "@nestjs/common";
import { apiReference } from "@scalar/nestjs-api-reference";

const DOCUMENT_URL = "/openapi.json";
const SCRIPT_PATH = "docs/scalar.js";

/** Scalar's single-file browser bundle, from the installed package rather than a CDN. */
const scriptFile = join(
  dirname(fileURLToPath(import.meta.resolve("@scalar/api-reference"))),
  "browser",
  "standalone.js",
);

@Controller(SCRIPT_PATH)
class ApiReferenceScriptController {
  @Get()
  script(): StreamableFile {
    return new StreamableFile(createReadStream(scriptFile), { type: "text/javascript" });
  }
}

/**
 * Displays the API description with Scalar at `GET /docs`. It only knows the document's URL, so
 * another viewer can replace it without touching the description; the page loads nothing from
 * third-party hosts. See docs/adr/ADR-008-openapi-contract-and-api-reference.md, decision 4.
 */
@Module({ controllers: [ApiReferenceScriptController] })
export class ApiReferenceModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        apiReference({
          url: DOCUMENT_URL,
          cdn: `/${SCRIPT_PATH}`,
          pageTitle: "Sports Statistics Platform API",
          withDefaultFonts: false,
          telemetry: false,
          agent: { disabled: true },
          mcp: { disabled: true },
        }),
      )
      .forRoutes({ path: "docs", method: RequestMethod.GET });
  }
}
