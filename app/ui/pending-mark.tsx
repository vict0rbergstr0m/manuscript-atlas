"use client";

import { useLinkStatus } from "next/link";

/** Rendered inside a Link: a small bar under the link while its page is on the way. */
export function PendingMark() {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" className="nav-pending" data-pending={pending ? "" : undefined} />;
}
