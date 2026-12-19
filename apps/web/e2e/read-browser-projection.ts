import { openCaptureStore } from "../src/features/live-capture/dexie-capture-service";

const unexpectedWrite = (): never => {
  throw new Error("The browser projection probe must not write capture data");
};

/** Reads the projection calculated by the real capture service in the browser. */
export const readBrowserProjection = async (gameId: string) => {
  const store = await openCaptureStore({
    databaseName: "statika-capture",
    deviceId: "e2e-projection-probe",
    newCommandId: unexpectedWrite,
    now: unexpectedWrite,
  });
  try {
    const service = await store.openCaptureService(gameId);
    if (service === undefined) {
      throw new Error(`The browser has no prepared game for ${gameId}`);
    }
    return await service.getProjection();
  } finally {
    store.close();
  }
};
