import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it } from "vitest";
import { AppModule, HealthIndicator, HealthService } from "./app";

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("AppModule", () => {
  it("injects a provider into another provider through its constructor type", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();

    const service = app.get(HealthService);

    expect(service.indicator).toBeDefined();
    expect(service.indicator).toBe(app.get(HealthIndicator));
  });

  it("listens on port 0 over a real socket and closes cleanly", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const nest = moduleRef.createNestApplication({ logger: false });
    app = nest;
    await nest.listen(0, "127.0.0.1");
    const server = nest.getHttpServer() as Server;
    const { port } = server.address() as AddressInfo;

    expect(port).toBeGreaterThan(0);
    const response = await fetch(`http://127.0.0.1:${port}/unknown-route`);
    expect(response.status).toBe(404);

    await nest.close();
    app = undefined;
    expect(server.listening).toBe(false);
  });
});
