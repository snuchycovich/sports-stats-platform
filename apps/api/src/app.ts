import { Module } from "@nestjs/common";
import { ErrorFormatModule } from "./errors/error-format";
import { HealthModule } from "./health/health";

@Module({ imports: [ErrorFormatModule, HealthModule] })
export class AppModule {}
