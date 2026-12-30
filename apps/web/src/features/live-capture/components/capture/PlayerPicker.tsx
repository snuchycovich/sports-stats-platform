import type { PlayerAttribution, PlayerSuggestion, RosterEntry } from "@stats/domain";
import { useState } from "react";
import type { KeyboardEvent } from "react";
import { Button } from "../../../../shared/components/Button";
import { Dialog } from "../../../../shared/components/Dialog";
import { Input } from "../../../../shared/components/Input";
import { pickerLabels } from "../../labels";
import { Keypad, appendDigit, deleteDigit } from "./Keypad";

const MAX_DIGITS = 2;

/** A player the operator can choose, with the jersey number used to filter it. */
type Candidate = {
  readonly key: string;
  readonly jersey: number;
  readonly label: string;
  readonly attribution: PlayerAttribution;
};

const fromEntry = (entry: RosterEntry): Candidate => ({
  key: `player:${entry.playerId}`,
  jersey: entry.jerseyNumber,
  label: pickerLabels.player(entry.jerseyNumber, entry.displayName, entry.playingPosition),
  attribution: { kind: "identified", playerId: entry.playerId },
});

const fromSuggestion = (
  suggestion: PlayerSuggestion,
  roster: readonly RosterEntry[],
): Candidate | undefined => {
  if (suggestion.kind === "unresolved") {
    return {
      key: `jersey:${suggestion.observedJersey}`,
      jersey: suggestion.observedJersey,
      label: pickerLabels.unresolved(suggestion.observedJersey),
      attribution: { kind: "unknown", observedJersey: suggestion.observedJersey },
    };
  }
  const entry = roster.find(({ playerId }) => playerId === suggestion.playerId);
  return entry === undefined ? undefined : fromEntry(entry);
};

const isCurrent = (candidate: Candidate, value: PlayerAttribution | undefined): boolean => {
  if (value === undefined) {
    return false;
  }
  const { attribution } = candidate;
  return value.kind === "identified"
    ? attribution.kind === "identified" && attribution.playerId === value.playerId
    : attribution.kind === "unknown" && attribution.observedJersey === value.observedJersey;
};

/** A search matches the start of the jersey number, or any part of the name, ignoring case. */
const matchesSearch = (entry: RosterEntry, search: string): boolean => {
  const query = search.trim().toLowerCase();
  return (
    String(entry.jerseyNumber).startsWith(query) ||
    (entry.displayName?.toLowerCase().includes(query) ?? false)
  );
};

/**
 * One player slot: suggested players first, and a jersey number, typed or tapped, that filters
 * them and the roster. Two digits on the roster select the player at once; a number that is not
 * on the roster can be used as unresolved. All players opens the whole roster with a search, and
 * the players on the field are shown when the caller knows them. See docs/ux/capture-flows.md,
 * "Rules".
 */
export const PlayerPicker = ({
  label,
  roster,
  suggestions,
  value,
  onChange,
  onField,
}: {
  readonly label: string;
  readonly roster: readonly RosterEntry[];
  readonly suggestions: readonly PlayerSuggestion[];
  readonly value?: PlayerAttribution;
  readonly onChange: (attribution: PlayerAttribution) => void;
  /** Players known to be on the field; the domain has no lineup yet. */
  readonly onField?: readonly string[];
}) => {
  const [jersey, setJersey] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState("");
  const byJersey = [...roster].sort((a, b) => a.jerseyNumber - b.jerseyNumber);

  const suggested = suggestions
    .map((suggestion) => fromSuggestion(suggestion, roster))
    .filter((candidate) => candidate !== undefined);
  const exactEntry = roster.find(({ jerseyNumber }) => String(jerseyNumber) === jersey);

  const choose = (attribution: PlayerAttribution) => {
    setJersey("");
    onChange(attribution);
  };

  const update = (next: string) => {
    if (next.length > MAX_DIGITS) {
      return;
    }
    const match = roster.find(({ jerseyNumber }) => String(jerseyNumber) === next);
    if (next.length === MAX_DIGITS && match !== undefined) {
      choose({ kind: "identified", playerId: match.playerId });
      return;
    }
    setJersey(next);
  };

  const submit = () => {
    if (exactEntry !== undefined) {
      choose({ kind: "identified", playerId: exactEntry.playerId });
    } else if (jersey !== "") {
      choose({ kind: "unknown", observedJersey: Number(jersey) });
    }
  };

  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      update(appendDigit(jersey, event.key));
    } else if (event.key === "Backspace") {
      event.preventDefault();
      update(deleteDigit(jersey));
    } else if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  };

  const candidates =
    jersey === ""
      ? suggested
      : [
          ...suggested,
          ...byJersey
            .map(fromEntry)
            .filter(({ key }) => !suggested.some((candidate) => candidate.key === key)),
        ].filter((candidate) => String(candidate.jersey).startsWith(jersey));

  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3">
      <ul aria-label={pickerLabels.players} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {candidates.map((candidate) => (
          <li key={candidate.key}>
            <Button
              pressed={isCurrent(candidate, value)}
              onClick={() => choose(candidate.attribution)}
            >
              {candidate.label}
            </Button>
          </li>
        ))}
      </ul>
      {jersey !== "" &&
        exactEntry === undefined &&
        !candidates.some(({ key }) => key === `jersey:${jersey}`) && (
          <Button onClick={() => choose({ kind: "unknown", observedJersey: Number(jersey) })}>
            {pickerLabels.useUnresolved(Number(jersey))}
          </Button>
        )}
      <Input
        label={pickerLabels.jerseyNumber}
        value={jersey}
        readOnly
        inputMode="none"
        onKeyDown={handleKey}
      />
      <Keypad value={jersey} onChange={update} />
      {onField !== undefined && (
        <ul aria-label={pickerLabels.onField} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {byJersey
            .filter(({ playerId }) => onField.includes(playerId))
            .map(fromEntry)
            .map((candidate) => (
              <li key={candidate.key}>
                <Button
                  pressed={isCurrent(candidate, value)}
                  onClick={() => choose(candidate.attribution)}
                >
                  {candidate.label}
                </Button>
              </li>
            ))}
        </ul>
      )}
      <Button onClick={() => setShowAll(true)}>{pickerLabels.allPlayers}</Button>
      <Dialog
        title={pickerLabels.allPlayers}
        open={showAll}
        onClose={() => {
          setShowAll(false);
          setSearch("");
        }}
      >
        <div className="flex flex-col gap-3">
          <Input
            label={pickerLabels.searchPlayers}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <ul aria-label={pickerLabels.roster} className="grid gap-2 sm:grid-cols-2">
            {byJersey
              .filter((entry) => matchesSearch(entry, search))
              .map(fromEntry)
              .map((candidate) => (
                <li key={candidate.key}>
                  <Button
                    pressed={isCurrent(candidate, value)}
                    onClick={() => {
                      setShowAll(false);
                      setSearch("");
                      choose(candidate.attribution);
                    }}
                  >
                    {candidate.label}
                  </Button>
                </li>
              ))}
          </ul>
        </div>
      </Dialog>
    </div>
  );
};
