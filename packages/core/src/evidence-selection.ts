import { Schema } from "effect"
import {
  PeriodCohortSelectionSchema,
  RunInvestigationSelectionSchema,
} from "./investigation-selection.js"
import { LinkedComparisonSelectionSchema } from "./linked-comparison.js"

/** Questions only: never arbitrary routes, credentials or captured evidence. */
export const EvidenceSelectionSchema = Schema.Union([
  RunInvestigationSelectionSchema,
  PeriodCohortSelectionSchema,
  LinkedComparisonSelectionSchema,
]).check(
  Schema.makeFilter(
    (value) =>
      new TextEncoder().encode(JSON.stringify(value)).byteLength <= 16384,
  ),
)
export type EvidenceSelection = typeof EvidenceSelectionSchema.Type
