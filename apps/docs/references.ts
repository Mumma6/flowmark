import {
  WorkflowErrorSchema,
  WorkflowFailureSchema,
  WorkflowProgressSchema,
} from "@flowmarkdev/core"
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
    {
      name: "WorkflowProgress",
      route: "/docs/reference/workflow-progress/",
      description: "The absolute progress snapshot accepted by progress().",
      guide: "/docs/reference/progress/",
      schema: WorkflowProgressSchema,
    },
    {
      name: "WorkflowError",
      route: "/docs/reference/workflow-error/",
      description: "The problem details accepted by error().",
      schema: WorkflowErrorSchema,
    },
  ],
} satisfies References
