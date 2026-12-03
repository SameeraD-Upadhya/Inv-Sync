"use client";

import { useQuery } from "@tanstack/react-query";

export interface OverviewMetrics {
  totalVariants: number;
  totalOnHand: number;
  totalReserved: number;
  heldReservations: number;
  pendingJobs: number;
  deadJobs: number;
  invariantsOk: boolean;
}

export function useOverviewMetrics() {
  return useQuery<OverviewMetrics>({
    queryKey: ["metrics", "overview"],
    queryFn: async () => {
      const res = await fetch("/api/metrics/overview");
      if (!res.ok) {
        throw new Error(`Failed to fetch overview metrics (${res.status})`);
      }
      const json = (await res.json()) as { data: OverviewMetrics };
      return json.data;
    },
    refetchInterval: () => (typeof document !== "undefined" && document.hidden ? false : 5000),
  });
}
