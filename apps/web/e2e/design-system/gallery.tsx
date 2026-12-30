import {
  PROTOTYPE_RULESET,
  PROTOTYPE_VERSIONS,
  calculateGame,
  suggestPlayers,
} from "@stats/domain";
import type {
  GameSetup,
  PlayObservation,
  PlayRevision,
  PlayerAttribution,
  UncertaintyReason,
} from "@stats/domain";
import { Check, ChevronsRight, Delete, Pencil, X } from "lucide-react";
import { StrictMode, useId, useState } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "../../src/shared/components/Button";
import { ContrastToggle } from "../../src/shared/components/ContrastToggle";
import { Dialog } from "../../src/shared/components/Dialog";
import { IconButton } from "../../src/shared/components/IconButton";
import { Input } from "../../src/shared/components/Input";
import { List, ListItem } from "../../src/shared/components/List";
import { StatusBadge } from "../../src/shared/components/StatusBadge";
import { Tabs } from "../../src/shared/components/Tabs";
import { ActionPad } from "../../src/features/live-capture/components/capture/ActionPad";
import type { PlayChoice } from "../../src/features/live-capture/components/capture/ActionPad";
import { PlayTimeline } from "../../src/features/live-capture/components/capture/PlayTimeline";
import { PlayerPicker } from "../../src/features/live-capture/components/capture/PlayerPicker";
import { SituationBar } from "../../src/features/live-capture/components/capture/SituationBar";
import { UncertaintyBadges } from "../../src/features/live-capture/components/capture/UncertaintyBadges";
import { YardsInput } from "../../src/features/live-capture/components/capture/YardsInput";
import type { SyncStatus } from "../../src/features/live-capture/sync/sync-status";
import "../../src/styles.css";

const Section = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-xl font-bold">
        {name}
      </h2>
      {children}
    </section>
  );
};

const Row = ({ children }: { readonly children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2">{children}</div>
);

const PLAYS = Array.from({ length: 12 }, (_, index) => 12 - index);

const PlayList = ({
  label,
  plays,
}: {
  readonly label: string;
  readonly plays: readonly number[];
}) => (
  <List label={label}>
    {plays.map((play) => (
      <ListItem key={play}>
        <span className="flex-1">Play {play}: Rush #22, +3</span>
        <StatusBadge dimension="sync" value="synced" />
        <IconButton icon={Pencil} label={`Correct play ${play}`} />
      </ListItem>
    ))}
  </List>
);

const DialogExample = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open dialog</Button>
      <Dialog title="Plays" open={open} onClose={() => setOpen(false)}>
        <PlayList label="All plays" plays={PLAYS} />
      </Dialog>
    </>
  );
};

// A small game for the capture components, written here so that the gallery needs no fixtures.
const setup: GameSetup = {
  gameId: "gallery",
  home: { id: "lobos", name: "Lobos" },
  away: { id: "halcones", name: "Halcones" },
  rosters: {
    home: {
      teamId: "lobos",
      entries: [
        { playerId: "rivas", jerseyNumber: 7, displayName: "Rivas", playingPosition: "QB" },
        { playerId: "mora", jerseyNumber: 22, displayName: "Mora", playingPosition: "RB" },
        { playerId: "soto", jerseyNumber: 81, displayName: "Soto", playingPosition: "WR" },
        { playerId: "vega", jerseyNumber: 84, displayName: "Vega", playingPosition: "WR" },
        { playerId: "pena", jerseyNumber: 88, displayName: "Pena", playingPosition: "TE" },
        { playerId: "luna", jerseyNumber: 40 },
      ],
    },
    away: { teamId: "halcones", entries: [{ playerId: "ruiz", jerseyNumber: 12 }] },
  },
  startingContext: { possession: "home", ballPosition: { side: "own", yardLine: 25 } },
  versions: PROTOTYPE_VERSIONS,
};

const player = (playerId: string): PlayerAttribution => ({ kind: "identified", playerId });

const observations: readonly PlayObservation[] = [
  {
    family: "rush",
    outcome: "rush",
    period: 1,
    segments: [{ kind: "rush", ballCarrier: player("mora"), yards: 4 }],
  },
  {
    family: "pass",
    outcome: "complete",
    period: 1,
    segments: [{ kind: "reception", passer: player("rivas"), receiver: player("soto"), yards: 12 }],
  },
  {
    family: "pass",
    outcome: "incomplete",
    period: 1,
    segments: [{ kind: "incompletion", passer: player("rivas"), target: player("pena") }],
  },
  {
    family: "rush",
    outcome: "rush",
    period: 1,
    segments: [{ kind: "rush", ballCarrier: { kind: "unknown", observedJersey: 33 }, yards: -2 }],
  },
];

const states: readonly Pick<PlayRevision, "captureCompleteness" | "reviewStatus">[] = [
  { captureCompleteness: "complete", reviewStatus: "confirmed" },
  { captureCompleteness: "minimal", reviewStatus: "draft" },
  { captureCompleteness: "complete", reviewStatus: "confirmed" },
  { captureCompleteness: "needs_details", reviewStatus: "needs_review" },
];

const plays: readonly PlayRevision[] = observations.map((observation, index) => ({
  playId: `play-${index + 1}`,
  gameId: setup.gameId,
  orderKey: String((index + 1) * 100).padStart(4, "0"),
  revision: 1,
  payloadVersion: 1,
  ...(states[index] ?? states[0]!),
  observation,
}));

const output = calculateGame({ setup, plays }, PROTOTYPE_RULESET);

const syncStatus: SyncStatus = {
  states: { "play-1": "synced", "play-2": "pending", "play-3": "conflict", "play-4": "local" },
  explanations: { "play-3": "The play was changed on another device." },
};

const reasons: readonly UncertaintyReason[] = [
  "missing_details",
  "unresolved_identity",
  "inconsistent_consequence",
  "unsupported_consequence",
  "sync_conflict",
  "pending_delivery",
];

const ActionPadExample = () => {
  const [selected, setSelected] = useState<PlayChoice>();
  return <ActionPad onSelect={setSelected} {...(selected === undefined ? {} : { selected })} />;
};

const PlayerPickerExample = () => {
  const [value, setValue] = useState<PlayerAttribution>();
  return (
    <PlayerPicker
      label="Receiver"
      roster={setup.rosters.home.entries}
      suggestions={suggestPlayers({
        roster: setup.rosters.home.entries,
        side: "home",
        family: "pass",
        role: "receiver",
        plays: plays.map(({ observation }) => ({ side: "home", observation })),
      })}
      onChange={setValue}
      onField={["rivas", "mora", "pena"]}
      {...(value === undefined ? {} : { value })}
    />
  );
};

const YardsInputExample = () => {
  const [yards, setYards] = useState("");
  return <YardsInput value={yards} onChange={setYards} />;
};

const noop = () => undefined;

/** Every shared and capture component with its states, for the automated checks and for review. */
const Gallery = () => (
  <>
    <header className="flex items-center justify-between border-b border-divider px-4 py-2">
      <span className="font-semibold">Statika</span>
      <ContrastToggle />
    </header>
    <main className="mx-auto max-w-3xl space-y-8 p-4">
      <h1 className="text-3xl font-bold">Design system</h1>
      <Section name="Button">
        <Row>
          <Button icon={Check} variant="primary">
            Save
          </Button>
          <Button>Default</Button>
          <Button variant="danger">Delete</Button>
          <Button disabled>Disabled</Button>
        </Row>
        <Row>
          <Button size="large" icon={ChevronsRight} pressed>
            Selected
          </Button>
          <Button size="large" pressed={false}>
            Not selected
          </Button>
        </Row>
      </Section>
      <Section name="IconButton">
        <Row>
          <IconButton icon={Delete} label="Delete last digit" />
          <IconButton icon={X} label="Clear" disabled />
        </Row>
      </Section>
      <Section name="Input">
        <Input label="Player name" hint="As written on the match sheet." />
        <Input label="Jersey number" defaultValue="-3" error="Enter zero or greater." />
        <Input label="Team" defaultValue="Lobos" disabled />
      </Section>
      <Section name="StatusBadge">
        <Row>
          <StatusBadge dimension="completeness" value="minimal" />
          <StatusBadge dimension="completeness" value="needs_details" />
          <StatusBadge dimension="completeness" value="complete" />
        </Row>
        <Row>
          <StatusBadge dimension="review" value="draft" />
          <StatusBadge dimension="review" value="needs_review" />
          <StatusBadge dimension="review" value="confirmed" />
        </Row>
        <Row>
          <StatusBadge dimension="sync" value="local" />
          <StatusBadge dimension="sync" value="pending" />
          <StatusBadge dimension="sync" value="synced" />
          <StatusBadge dimension="sync" value="conflict" />
        </Row>
        <Row>
          <StatusBadge dimension="capture" value="in_progress" />
          <StatusBadge dimension="capture" value="closed" />
        </Row>
        <Row>
          <StatusBadge dimension="result" value="provisional" />
          <StatusBadge dimension="result" value="validated" />
          <StatusBadge dimension="certainty" value="uncertain" />
        </Row>
      </Section>
      <Section name="List">
        <PlayList label="Recent plays" plays={PLAYS.slice(0, 2)} />
      </Section>
      <Section name="Tabs">
        <Tabs
          label="Play filters"
          tabs={[
            { value: "all", label: "All", content: <p>Every play.</p> },
            { value: "to-complete", label: "To complete", content: <p>Plays to complete.</p> },
            { value: "conflicts", label: "Conflicts", content: <p>Plays in conflict.</p> },
          ]}
        />
      </Section>
      <Section name="Dialog">
        <DialogExample />
      </Section>
      <Section name="SituationBar">
        {/* One bar at a time: each is a "Situation" landmark, which must be unique on a page. */}
        <Tabs
          label="Situation examples"
          tabs={[
            {
              value: "calculated",
              label: "Calculated",
              content: (
                <SituationBar
                  setup={setup}
                  ruleset={PROTOTYPE_RULESET}
                  situation={output.situation}
                />
              ),
            },
            {
              value: "complete",
              label: "Period, clock, score",
              content: (
                <SituationBar
                  setup={setup}
                  ruleset={PROTOTYPE_RULESET}
                  situation={output.situation}
                  period={2}
                  clockSeconds={425}
                  score={{ home: 7, away: 3 }}
                  onEditSituation={noop}
                  onEditPeriod={noop}
                />
              ),
            },
            {
              value: "unknown",
              label: "Unknown",
              content: (
                <SituationBar
                  setup={setup}
                  ruleset={PROTOTYPE_RULESET}
                  situation={null}
                  onEditSituation={noop}
                />
              ),
            },
          ]}
        />
      </Section>
      <Section name="ActionPad">
        <ActionPadExample />
      </Section>
      <Section name="PlayerPicker">
        <PlayerPickerExample />
      </Section>
      <Section name="YardsInput">
        <YardsInputExample />
      </Section>
      <Section name="YardsInput, disabled">
        <YardsInput value="" onChange={noop} disabled />
      </Section>
      <Section name="PlayTimeline">
        <PlayTimeline
          setup={setup}
          plays={plays}
          output={output}
          syncStatus={syncStatus}
          onReview={noop}
        />
      </Section>
      <Section name="UncertaintyBadges">
        <UncertaintyBadges reasons={reasons} />
      </Section>
    </main>
  </>
);

const root = document.getElementById("root");
if (root === null) {
  throw new Error('design-system.html must contain an element with id "root".');
}

createRoot(root).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
);
