"use client";

import { ErrorState } from "@/components/domain/ErrorState";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="p-8">
      <ErrorState
        message={`${error.message}${error.digest ? ` (digest: ${error.digest})` : ""}`}
        onRetry={reset}
      />
    </div>
  );
}
