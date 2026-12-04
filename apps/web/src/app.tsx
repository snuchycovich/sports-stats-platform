import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router";
import {
  LiveCaptureScreen,
  SEED_GAME_ID,
  createInMemoryCaptureService,
  createSeedGamePackageSource,
  loadGame,
} from "./features/live-capture";
import type { CaptureService, GamePackageSource, LoadedGame } from "./features/live-capture";
import { labels } from "./shared/i18n/labels";

const captureRoute = (gameId: string): string => `/games/${encodeURIComponent(gameId)}/capture`;

const gamePackageSource = createSeedGamePackageSource();

/** Loads the game named in the URL, then renders its Live Capture screen. */
const CaptureRoute = ({ source }: { readonly source: GamePackageSource }) => {
  const gameId = useParams()["gameId"] ?? "";
  const [loaded, setLoaded] = useState<{
    readonly gameId: string;
    readonly game: LoadedGame;
    readonly captureService?: CaptureService;
  }>();

  useEffect(() => {
    let current = true;
    void loadGame(source, gameId).then((game) => {
      if (current) {
        const captureService =
          game.kind === "ready"
            ? createInMemoryCaptureService(game.setup, game.ruleset)
            : undefined;
        setLoaded({ gameId, game, ...(captureService === undefined ? {} : { captureService }) });
      }
    });
    return () => {
      current = false;
    };
  }, [source, gameId]);

  return loaded?.gameId === gameId ? <LiveCaptureScreen key={gameId} {...loaded} /> : null;
};

export const App = () => (
  <BrowserRouter>
    <header className="border-b border-gray-200 px-4 py-2 font-semibold">{labels.appName}</header>
    <Routes>
      <Route path="/" element={<Navigate to={captureRoute(SEED_GAME_ID)} replace />} />
      <Route path="/games/:gameId/capture" element={<CaptureRoute source={gamePackageSource} />} />
    </Routes>
  </BrowserRouter>
);
