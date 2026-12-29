import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import type { ReactNode } from "react";
import { focusRing } from "./control-styles";

type TabItem = {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
};

/** Views of the same content, one at a time. The first tab is selected at the start. */
export const Tabs = ({
  label,
  tabs,
}: {
  readonly label: string;
  readonly tabs: readonly TabItem[];
}) => (
  <BaseTabs.Root defaultValue={tabs[0]?.value}>
    {/* The arrow keys show the next panel at once, without a second key press. */}
    <BaseTabs.List
      activateOnFocus
      aria-label={label}
      className="flex flex-wrap border-b-2 border-control"
    >
      {tabs.map((tab) => (
        <BaseTabs.Tab
          key={tab.value}
          value={tab.value}
          className={`-mb-0.5 min-h-touch min-w-touch cursor-pointer border-b-4 border-transparent px-4 font-bold text-muted aria-selected:border-action aria-selected:text-action ${focusRing}`}
        >
          {tab.label}
        </BaseTabs.Tab>
      ))}
    </BaseTabs.List>
    {tabs.map((tab) => (
      <BaseTabs.Panel key={tab.value} value={tab.value} className={`py-3 ${focusRing}`}>
        {tab.content}
      </BaseTabs.Panel>
    ))}
  </BaseTabs.Root>
);
