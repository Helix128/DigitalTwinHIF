import type { DataStatus } from "../../domain/types";
import { STATUS_STYLE } from "../../application/labels";

export function StatusBadge({ status }: { status: DataStatus }) {
  return (
    <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${STATUS_STYLE[status]}`}>
      {status}
    </span>
  );
}
