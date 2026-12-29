import { useEffect, useMemo, useRef, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router";
import {
  LiveCaptureScreen,
  createHttpGamePackageSource,
  openCaptureStore,
  restoreCapture,
} from "./features/live-capture";
import type {
  CaptureStore,
  GamePackageSource,
  RestoredCapture,
  SyncDependencies,
} from "./features/live-capture";
import type { CaptureScreenProps } from "./features/live-capture/types/capture-screen-props";
import { ConnectionStatus } from "./shared/components/ConnectionStatus";
import { ContrastToggle } from "./shared/components/ContrastToggle";
import { labels } from "./shared/i18n/labels";

const captureRoute = (gameId: string): string => `/games/${encodeURIComponent(gameId)}/capture`;

/** Where the API is served: the same origin under `/api` unless the build names another URL. */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api";

const gamePackageSource = createHttpGamePackageSource(API_BASE_URL);

/** What triggers a game's synchronization, and how it reaches the API. */
const syncDependencies: SyncDependencies = {
  apiBaseUrl: API_BASE_URL,
  fetch: (input, init) => globalThis.fetch(input, init),
  events: { window, document },
  onError: (error) => {
    console.error("Synchronization failed", error);
  },
};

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
    void restoreCapture(openLocalStore, source, gameId, syncDependencies).then((capture) => {
      if (current) {
        setLoaded({ gameId, capture });
      }
    });
    return () => {
      current = false;
    };
  }, [source, gameId]);

  const capture = loaded?.gameId === gameId ? loaded.capture : undefined;
  const startSync = capture?.startSync;
  const handle = useRef<{ readonly retry: () => Promise<void> } | undefined>(undefined);
  const listeners = useRef(new Set<() => void>());

  useEffect(() => {
    const started = startSync?.(() => {
      for (const listener of listeners.current) {
        listener();
      }
    });
    handle.current = started;
    return () => {
      started?.stop();
      handle.current = undefined;
    };
  }, [startSync]);

  const sync = useMemo((): CaptureScreenProps["sync"] => {
    if (
      capture?.startSync === undefined ||
      capture.readSyncStatus === undefined ||
      capture.initialSyncStatus === undefined
    ) {
      return undefined;
    }
    return {
      retry: async () => handle.current?.retry(),
      initialStatus: capture.initialSyncStatus,
      readStatus: capture.readSyncStatus,
      subscribe: (listener) => {
        listeners.current.add(listener);
        return () => {
          listeners.current.delete(listener);
        };
      },
    };
  }, [capture]);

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
      {...(sync === undefined ? {} : { sync })}
    />
  );
};

export const App = () => (
  <BrowserRouter>
    <header className="flex items-center justify-between border-b border-gray-200 px-4 py-2">
      <span className="font-semibold">{labels.appName}</span>
      <div className="flex items-center gap-3">
        <ConnectionStatus />
        <ContrastToggle />
      </div>
    </header>
    <Routes>
      <Route path="/" element={<Navigate to={captureRoute(DEFAULT_GAME_ID)} replace />} />
      <Route path="/games/:gameId/capture" element={<CaptureRoute source={gamePackageSource} />} />
    </Routes>
  </BrowserRouter>
);
