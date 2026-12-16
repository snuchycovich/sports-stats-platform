import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router";
import {
  LiveCaptureScreen,
  createHttpGamePackageSource,
  openCaptureStore,
  restoreCapture,
} from "./features/live-capture";
import type { CaptureStore, GamePackageSource, RestoredCapture } from "./features/live-capture";
import { ConnectionStatus } from "./shared/components/ConnectionStatus";
import { labels } from "./shared/i18n/labels";

const captureRoute = (gameId: string): string => `/games/${encodeURIComponent(gameId)}/capture`;

/** Where the API is served: the same origin under `/api` unless the build names another URL. */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api";

const gamePackageSource = createHttpGamePackageSource(API_BASE_URL);

/** The game `/` opens until games can be chosen: the reference game prepared on the API. */
const DEFAULT_GAME_ID = "ref-game";

const DEVICE_ID_KEY = "statika-device-id";

/** A stable ID for this browser profile, used to tell devices apart in command diagnostics. */
const deviceId = (): string => {
  const existing = localStorage.getItem(DEVICE_ID_KEY);
  if (existing !== null) {
    return existing;
  }
  const created = crypto.randomUUID();
  localStorage.setItem(DEVICE_ID_KEY, created);
  return created;
};

let capturePromise: Promise<CaptureStore> | undefined;

/** The local database is opened once per page. */
const openLocalStore = (): Promise<CaptureStore> => {
  capturePromise ??= openCaptureStore({
    databaseName: "statika-capture",
    deviceId: deviceId(),
    newCommandId: () => crypto.randomUUID(),
    now: () => new Date().toISOString(),
  });
  return capturePromise;
};

/** Restores the game named in the URL from the local database, then renders its Live Capture. */
const CaptureRoute = ({ source }: { readonly source: GamePackageSource }) => {
  const gameId = useParams()["gameId"] ?? "";
  const [loaded, setLoaded] = useState<{
    readonly gameId: string;
    readonly capture: RestoredCapture;
  }>();

  useEffect(() => {
    let current = true;
    void restoreCapture(openLocalStore, source, gameId).then((capture) => {
      if (current) {
        setLoaded({ gameId, capture });
      }
    });
    return () => {
      current = false;
    };
  }, [source, gameId]);

  if (loaded?.gameId !== gameId) {
    return null;
  }
  const { game, initialPlays, captureService, closure } = loaded.capture;
  return (
    <LiveCaptureScreen
      key={gameId}
      game={game}
      initialPlays={initialPlays}
      {...(captureService === undefined ? {} : { captureService })}
      {...(closure === undefined ? {} : { closure })}
    />
  );
};

export const App = () => (
  <BrowserRouter>
    <header className="flex items-center justify-between border-b border-gray-200 px-4 py-2">
      <span className="font-semibold">{labels.appName}</span>
      <ConnectionStatus />
    </header>
    <Routes>
      <Route path="/" element={<Navigate to={captureRoute(DEFAULT_GAME_ID)} replace />} />
      <Route path="/games/:gameId/capture" element={<CaptureRoute source={gamePackageSource} />} />
    </Routes>
  </BrowserRouter>
);
