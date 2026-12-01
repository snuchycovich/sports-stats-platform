import { Injectable, Module } from "@nestjs/common";

@Injectable()
export class HealthIndicator {}

@Injectable()
export class HealthService {
  constructor(readonly indicator: HealthIndicator) {}
}

@Module({ providers: [HealthIndicator, HealthService] })
export class AppModule {}
