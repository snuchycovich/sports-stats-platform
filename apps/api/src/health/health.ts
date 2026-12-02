import { Controller, Get, Module } from "@nestjs/common";
import { SUPPORTED_PAYLOAD_VERSIONS } from "@stats/contracts";
import { ENGINE_VERSION } from "@stats/domain";

type HealthReport = {
  readonly status: "ok";
  readonly engineVersion: typeof ENGINE_VERSION;
  readonly payloadVersions: typeof SUPPORTED_PAYLOAD_VERSIONS;
};

const healthReport: HealthReport = {
  status: "ok",
  engineVersion: ENGINE_VERSION,
  payloadVersions: SUPPORTED_PAYLOAD_VERSIONS,
};

@Controller("health")
class HealthController {
  @Get()
  check(): HealthReport {
    return healthReport;
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
