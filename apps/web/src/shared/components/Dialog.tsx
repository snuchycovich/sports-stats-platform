import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { labels } from "../i18n/labels";
import { IconButton } from "./IconButton";

/**
 * A modal panel over the page. Its owner controls it: `onClose` reports that the operator asked
 * to close it, and the dialog stays open until `open` changes, for example to confirm the loss
 * of unsaved changes first.
 */
export const Dialog = ({
  title,
  open,
  onClose,
  children,
}: {
  readonly title: string;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => (
  <BaseDialog.Root
    open={open}
    onOpenChange={(nextOpen) => {
      if (!nextOpen) {
        onClose();
      }
    }}
  >
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className="fixed inset-0 z-10 bg-ink/65" />
      <BaseDialog.Popup className="fixed top-1/2 left-1/2 z-10 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-panel border-2 border-ink bg-surface text-ink outline-none">
        <div className="flex items-center justify-between gap-3 border-b border-divider p-3 pl-4">
          <BaseDialog.Title className="text-xl font-bold">{title}</BaseDialog.Title>
          <BaseDialog.Close render={<IconButton icon={X} label={labels.close} />} />
        </div>
        <div className="overflow-y-auto overscroll-contain p-4">{children}</div>
      </BaseDialog.Popup>
    </BaseDialog.Portal>
  </BaseDialog.Root>
);
