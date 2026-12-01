import { dataExportsRouter } from "./data-exports-router"
import { projectSharingRouter } from "./project-sharing-router"
import { accountSessionsRouter } from "./account-sessions-router"
import { dataLifecycleRouter } from "./data-lifecycle-router"
import { accountLifecycleRouter } from "./account-lifecycle-router"
import { t } from "./context"
import { healthRouter } from "./health-router"
import { projectRouter } from "./project-router"
import { repositoryInstallationRouter } from "./repository-installation-router"
import { onboardingRouter } from "./onboarding-router"
import { agentAccessRouter } from "./agent-access-router"
import { resultDeclarationsRouter } from "./result-declarations-router"
import { workflowRouter } from "./workflow-router"
import { searchRouter } from "./search-router"
import { runRouter } from "./run-router"

export const appRouter = t.router({
  dataExports: dataExportsRouter,
  projectSharing: projectSharingRouter,
  accountSessions: accountSessionsRouter,
  dataLifecycle: dataLifecycleRouter,
  accountLifecycle: accountLifecycleRouter,
  health: healthRouter,
  project: projectRouter,
  repositoryInstallation: repositoryInstallationRouter,
  onboarding: onboardingRouter,
  agentAccess: agentAccessRouter,
  resultDeclarations: resultDeclarationsRouter,
  workflow: workflowRouter,
  search: searchRouter,
  run: runRouter,
})

export type AppRouter = typeof appRouter
