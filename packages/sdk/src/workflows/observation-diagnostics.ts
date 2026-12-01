import type { Flow } from "../types/index.js"
import type { FlowmarkObservationError } from "../errors/index.js"

/** Internal capability shared with the existing client delivery diagnostics. */
export const diagnoseObservation = Symbol("Flowmark.diagnoseObservation")
export type ObservationDiagnosticFlow = Flow & {
  readonly [diagnoseObservation]?: (error: FlowmarkObservationError) => void
}
