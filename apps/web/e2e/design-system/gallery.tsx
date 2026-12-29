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

/** Every shared component with its states, for the automated checks and for review. */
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
