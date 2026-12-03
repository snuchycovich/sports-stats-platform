import type { ContractIssue } from "@stats/contracts";
import { labels } from "../labels";
import type { CaptureScreenProps } from "../types/capture-screen-props";
import { ReadyGame } from "./ReadyGame";

const InvalidGame = ({ issues }: { readonly issues: readonly ContractIssue[] }) => (
  <div role="alert" className="space-y-2 rounded border-2 border-error p-3">
    <p className="font-medium text-error">{labels.invalidPackage}</p>
    <details>
      <summary className="min-h-touch cursor-pointer content-center">
        {labels.technicalDetails}
      </summary>
      <ul className="font-mono text-sm">
        {issues.map((issue, index) => (
          <li key={`${index}:${issue.path.join(".")}:${issue.code}`}>
            {issue.path.join(".")}: {issue.code}
          </li>
        ))}
      </ul>
    </details>
  </div>
);

export const GameContent = (props: CaptureScreenProps) => {
  const { game } = props;
  switch (game.kind) {
    case "ready":
      return <ReadyGame {...props} game={game} />;
    case "invalid":
      return <InvalidGame issues={game.issues} />;
    case "not_found":
      return <p className="font-medium">{labels.gameNotFound}</p>;
    case "unavailable":
      return (
        <p role="alert" className="rounded border-2 border-error p-3 font-medium text-error">
          {labels.gameUnavailable}
        </p>
      );
  }
};
