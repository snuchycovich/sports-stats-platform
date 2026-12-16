import { Module } from "@nestjs/common";
import { ApiReferenceModule } from "./api-reference/api-reference";
import { ErrorFormatModule } from "./errors/error-format";
import { GamePackagesModule } from "./game-packages/game-packages";
import { HealthModule } from "./health/health";
import { OpenApiModule } from "./openapi/openapi";
import { PlaysModule } from "./plays/plays";

@Module({
  imports: [
    ErrorFormatModule,
    HealthModule,
    GamePackagesModule,
    PlaysModule,
    OpenApiModule,
    ApiReferenceModule,
  ],
})
export class AppModule {}
