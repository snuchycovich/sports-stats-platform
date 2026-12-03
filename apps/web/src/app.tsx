import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router";
import { SEED_GAME_ID, createSeedGamePackageSource, loadGame } from "./game-package/load-game";
import type { GamePackageSource, LoadedGame } from "./game-package/load-game";
import { labels } from "./i18n/labels";
import { LiveCaptureScreen } from "./live-capture/LiveCaptureScreen";

const captureRoute = (gameId: string): string => `/games/${encodeURIComponent(gameId)}/capture`;

const gamePackageSource = createSeedGamePackageSource();

/** Loads the game named in the URL, then renders its Live Capture screen. */
const CaptureRoute = ({ source }: { readonly source: GamePackageSource }) => {
  const gameId = useParams()["gameId"] ?? "";
  const [loaded, setLoaded] = useState<{ readonly gameId: string; readonly game: LoadedGame }>();

  useEffect(() => {
    let current = true;
    void loadGame(source, gameId).then((game) => {
      if (current) {
        setLoaded({ gameId, game });
      }
    });
    return () => {
      current = false;
    };
  }, [source, gameId]);

  return loaded?.gameId === gameId ? <LiveCaptureScreen game={loaded.game} /> : null;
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
