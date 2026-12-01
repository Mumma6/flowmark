import { type ChartConfig } from "@flowmark/ui"

export const compareConfig = {
  current: {
    label: "This run",
    color: "hsl(var(--chart-1))",
  },
  median: {
    label: "Peer median",
    color: "hsl(var(--chart-2))",
  },
  p95: {
    label: "Peer p95",
    color: "hsl(var(--chart-4))",
  },
} satisfies ChartConfig

export function axisDuration(value: number) {
  return value < 1000
    ? `${Math.round(value)}ms`
    : `${(value / 1000).toFixed(1)}s`
}
