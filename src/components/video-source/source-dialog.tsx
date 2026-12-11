"use client";

import type { Source } from "@/lib/player/types";
import { LinkSourceDialog } from "./link-source-dialog";

/** Demo never probes remote media or performs a hosted mutation. */
export function SourceDialog({
  open,
  onOpenChange,
  onLoad,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoad: (source: Source) => void;
}) {
  return (
    <LinkSourceDialog
      open={open}
      onOpenChange={onOpenChange}
      demo
      onLoad={async (source) => {
        onLoad(source);
        return true;
      }}
    />
  );
}
