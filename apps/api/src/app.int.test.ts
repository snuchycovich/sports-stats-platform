import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Injectable, Module } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it } from "vitest";
import { AppModule } from "./app";

// Probe for constructor injection without an @Inject token: Nest can only resolve the
// dependency from the design:paramtypes metadata emitted for ProbeConsumer.
@Injectable()
class ProbeDependency {}

@Injectable()
class ProbeConsumer {
  constructor(readonly dependency: ProbeDependency) {}
}

@Module({ imports: [AppModule], providers: [ProbeDependency, ProbeConsumer] })
class ProbeModule {}

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("AppModule", () => {
  it("injects a provider into another provider through its constructor type", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();

    const consumer = app.get(ProbeConsumer);

    expect(consumer.dependency).toBeDefined();
    expect(consumer.dependency).toBe(app.get(ProbeDependency));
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
