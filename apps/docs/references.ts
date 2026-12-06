import { WorkflowFailureSchema } from "@flowmarkdev/core"
import type { References } from "stato-docs/references"

export default {
  schemas: [
    {
      name: "WorkflowFailure",
      title: "WorkflowFailure",
      route: "/docs/reference/workflow-failure/",
      description: "Fields accepted by workflow and operation failures.",
      schema: WorkflowFailureSchema,
    },
  ],
} satisfies References
