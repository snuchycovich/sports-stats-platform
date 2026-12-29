import type { ReactNode } from "react";

/** A named list of rows. Set `ordered` when the position of an item has a meaning. */
export const List = ({
  label,
  ordered = false,
  children,
}: {
  readonly label: string;
  readonly ordered?: boolean;
  readonly children: ReactNode;
}) => {
  const Element = ordered ? "ol" : "ul";
  return (
    // Safari drops the list role from lists without markers, so it is explicit.
    <Element role="list" aria-label={label} className="divide-y divide-divider">
      {children}
    </Element>
  );
};

/** One row of a `List`; its parts wrap on a narrow screen. */
export const ListItem = ({ children }: { readonly children: ReactNode }) => (
  <li className="flex min-h-touch flex-wrap items-center gap-2 py-2">{children}</li>
);
