import { WorkflowFailureSchema } from "@flowmarkdev/core"
// Stato validates this module at build time. Its Effect 4.2 AST types differ
// from the public core package’s 4.1 declarations.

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
}
