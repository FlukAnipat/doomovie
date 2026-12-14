"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// Same Base UI composition as shadcn Dialog; shared by dialogs and mobile sheet.
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  sheet = false,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
  sheet?: boolean;
  className?: string | undefined;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="modal-backdrop" />
        <Dialog.Viewport
          className={cn("modal-viewport", sheet && "sheet-viewport")}
        >
          <Dialog.Popup className={cn("modal", sheet && "sheet", className)}>
            <header className="modal-header">
              <div>
                <Dialog.Title className="modal-title">{title}</Dialog.Title>
                <Dialog.Description className="muted">
                  {description}
                </Dialog.Description>
              </div>
              <Dialog.Close className="icon-button" aria-label="ปิดหน้าต่าง">
                <X aria-hidden="true" size={20} />
              </Dialog.Close>
            </header>
            {children}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
