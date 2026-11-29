import {
  RuntimeLessonSchema,
  RuntimeProbeReferenceSchema,
  RuntimeQuestionCheckSchema,
  RuntimeQuestionSchema,
  lessonConstraints,
  questionProbeIds,
} from "@flowmarkdev/core"
import { Array, Effect, Schema } from "effect"
import { InvalidInput } from "../../../errors.js"
import type { ProjectReader } from "../models/project-reader.js"
import { classifyQuestionDistinction } from "../rules/assess-question-fixture.js"
import { checkRuntimeQuestion } from "./check-runtime-question.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import { readRuntimeCitation } from "./runtime-citations.js"

export const ProposeLessonInputSchema = Schema.Struct({
  id: RuntimeLessonSchema.fields.id,
  revision: RuntimeLessonSchema.fields.revision,
  question: RuntimeQuestionSchema,
  probeId: RuntimeLessonSchema.fields.probeId,
  test: RuntimeLessonSchema.fields.test,
  bindingId: RuntimeProbeReferenceSchema.fields.bindingId,
  deploymentId: RuntimeProbeReferenceSchema.fields.deploymentId,
  environment: RuntimeProbeReferenceSchema.fields.probeId,
  evidence: Schema.Union([
    RuntimeLessonSchema.fields.evidence.members[0],
    Schema.Struct({
      kind: Schema.Literal("fixture"),
      selection: RuntimeQuestionCheckSchema,
    }),
  ]),
})

const invalid = (cause: string) => new InvalidInput({ cause })
const sameQuestion = Schema.toEquivalence(RuntimeQuestionSchema)

export const proposeRuntimeLesson = Effect.fn("proposeRuntimeLesson")(
  function* (
    reader: ProjectReader,
    projectId: string,
    citationSecret: string,
    raw: unknown,
  ) {
    const input = yield* Schema.decodeUnknownEffect(ProposeLessonInputSchema, {
      onExcessProperty: "error",
    })(raw).pipe(
      Effect.mapError(() =>
        invalid(
          "Supply a reviewed question, an evidenced deployment and a repository regression test path.",
        ),
      ),
    )
    const { question, bindingId, deploymentId } = input
    if (question.excludedReason) {
      return yield* invalid("The question is excluded.")
    }
    const reads = yield* GetProjectWorkflowData
    const {
      mappings: [mapping],
    } = yield* reads.artifactMappings(reader, {
      repository: question.scope.repository,
      environment: input.environment,
      receipt: { bindingId, deploymentId },
    })
    const probeIds = questionProbeIds(question)
    const site = mapping?.manifest.probes.find(
      (probe) => probe.probeId === input.probeId,
    )
    if (
      !mapping ||
      mapping.service !== question.scope.service ||
      !site ||
      site.location.kind !== "source" ||
      !probeIds.includes(site.probeId) ||
      !probeIds.every((id) =>
        mapping.manifest.probes.some(
          (probe) =>
            probe.probeId === id &&
            probe.behaviorId === question.behaviorId &&
            probe.behaviorRevision === question.behaviorRevision &&
            probe.location.kind === "source",
        ),
      )
    ) {
      return yield* invalid(
        "The question and lesson site must map to the selected artifact.",
      )
    }
    const context = {
      bindingId,
      deploymentId,
      environment: mapping.environment,
      artifactDigest: mapping.manifest.artifactDigest,
      sourceRevision: mapping.manifest.revision,
      allowedChangeNamespaces: [question.changeNamespace],
    }
    const evidence = yield* Effect.gen(function* () {
      if (input.evidence.kind === "fixture") {
        const { selection } = input.evidence
        if (
          !sameQuestion(selection.question, question) ||
          selection.bindingId !== bindingId ||
          selection.deploymentId !== deploymentId ||
          selection.environment !== context.environment ||
          selection.artifactDigest !== context.artifactDigest ||
          selection.sourceRevision !== context.sourceRevision
        ) {
          return yield* invalid(
            "The fixture must verify the same question and deployment.",
          )
        }
        const readiness = yield* checkRuntimeQuestion(reader, selection)
        if (readiness.status !== "verified") {
          return yield* invalid(
            "The stored fixture does not verify this lesson's question.",
          )
        }
        return {
          kind: "verified-fixture" as const,
          fixtureId: selection.fixture,
        }
      }
      const cited = yield* readRuntimeCitation(
        citationSecret,
        input.evidence.handle,
        (citedProject) => (citedProject === projectId ? reader : undefined),
      )
      if (
        cited.status !== "exact" ||
        cited.environment !== mapping.environment ||
        cited.probe.bindingId !== bindingId ||
        cited.probe.deploymentId !== deploymentId ||
        cited.probe.artifactDigest !== context.artifactDigest ||
        !probeIds.includes(cited.probe.probeId)
      ) {
        return yield* invalid(
          "The citation is unavailable for the selected question and artifact.",
        )
      }
      const supported = yield* Effect.forEach(cited.examples, (example) =>
        Effect.gen(function* () {
          const run = yield* reads.runInvestigationSummary(
            reader,
            example.runId,
          )
          if (run.workflow !== question.scope.workflow) {
            return false
          }
          const observations = Array.map(
            example.events,
            (event) => event.runtimeObservation,
          )
          return (
            classifyQuestionDistinction(
              observations,
              question,
              context,
              mapping,
            ).status === "observed"
          )
        }),
      )
      if (!supported.some(Boolean)) {
        return yield* invalid(
          "The cited observations do not establish a case for this question.",
        )
      }
      return input.evidence
    })
    const contents = yield* Schema.decodeUnknownEffect(RuntimeLessonSchema)({
      version: 1,
      id: input.id,
      revision: input.revision,
      statement:
        question.predicate === "receipt-for-same-change"
          ? lessonConstraints.committedReceipt
          : lessonConstraints.laterConfirmation,
      repository: mapping.manifest.repository,
      behaviorId: site.behaviorId,
      behaviorRevision: site.behaviorRevision,
      probeId: site.probeId,
      path: site.location.path,
      symbol: site.location.symbol,
      questionId: question.id,
      questionRevision: question.revision,
      question,
      test: input.test,
      sourceRevision: mapping.manifest.revision,
      evidence,
    }).pipe(
      Effect.mapError(() =>
        invalid(
          "The proposed lesson contains unsupported repository metadata.",
        ),
      ),
    )
    return {
      status: "proposed" as const,
      file: {
        path: `.flowmark/lessons/${contents.id}.json`,
        contents: JSON.stringify(contents, null, 2) + "\n",
      },
    }
  },
)
