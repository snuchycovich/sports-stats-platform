import { Module } from "@nestjs/common";
import { ErrorFormatModule } from "./errors/error-format";
import { HealthModule } from "./health/health";
import { PlaysModule } from "./plays/plays";

@Module({ imports: [ErrorFormatModule, HealthModule, PlaysModule] })
export class AppModule {}
