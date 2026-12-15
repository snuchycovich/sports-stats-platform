import { Controller, Get, Module } from "@nestjs/common";
import { createOpenApiDocument } from "./openapi-document";

const openApiDocument = createOpenApiDocument();

@Controller("openapi.json")
class OpenApiController {
  @Get()
  document(): typeof openApiDocument {
    return openApiDocument;
  }
}

/** Serves the API description at `GET /openapi.json`. See docs/adr/ADR-008-openapi-contract-and-api-reference.md. */
@Module({ controllers: [OpenApiController] })
export class OpenApiModule {}
