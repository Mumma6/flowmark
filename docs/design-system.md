# Flowmark design system

Studio lets a human inspect the evidence their coding agent saw, set access and resolve observation gaps. Use charcoal surfaces, restrained lime emphasis and accessible shared components.

## Product meaning comes first

Show workflow identity, run lifecycle and reported result as separate facts.
A completed run can report skipped items or a legitimate negative business
result. It does not establish that an external business process succeeded.

- **Completed:** application reported terminal completion.
- **Failed:** application reported terminal failure.
- **No final outcome:** no terminal event recorded; no claim the work is active.
- **Not reported:** the application did not attach the relevant result.
- **Last reported progress:** an absolute snapshot, never a heartbeat.

Do not classify arbitrary result keys as success, warning or failure. Pending
and overdue confirmations require the existing explicit expectation contract;
missing telemetry alone establishes neither. Business analytics use declared
fields, immutable revisions, exact cohorts and visible coverage. These capabilities
already exist; preserve their semantics when composing Studio views.

Design for [connections and policy, runtime evidence, and coverage and exceptions](product.md#the-smallest-useful-studio). Retain source labels, return navigation and visible uncertainty when reusing an existing view.

## Foundations

Use Tailwind utilities and semantic theme variables. No app-local CSS classes,
CSS modules or inline layout styling. Data-driven chart geometry may use inline
values. Dashboard theme variables live in
[globals.css](../apps/dashboard/app/globals.css) and map through
[tailwind.config.ts](../apps/dashboard/tailwind.config.ts).

Dark is the default, with saved light/system preferences respected. Theme
selection must hydrate consistently before reading the client preference.

### Color roles

- `background` / `foreground`: main canvas and primary text.
- `card` / `card-foreground`: coherent information panels.
- `muted` / `muted-foreground`: quiet grouping and supporting text.
- `border`: structural division, not decoration around every item.
- `primary`: Flowmark mark, deliberate primary action and selected navigation.
  Dark HSL 98 82% 78%; light HSL 105 45% 26%.
- `success`: explicit recorded completion; separate from brand emphasis.
- `destructive`: explicit terminal failures and failed requests.
- `warning` / `info`: available semantic roles; use only for defined meaning.
- `chart-1` through `chart-5`: chart series, paired with visible labels.

Success Badge colors have semantic CSS-variable fallbacks so shared consumers
without the dashboard palette still render correctly. Status includes a visible
text label and a marker; it must never rely on color alone. Do not paint an entire
workflow green because its recorded runs completed.

### Typography

Keep the system sans stack; no remote font dependency. Use sentence case.
Page headings use 28/36 px on desktop and 24/36 px on mobile; section headings
16/24 px semibold; body and tables 14 px; supporting text 12 px with readable
line height. Main metrics use 30/36 px medium and tabular numerals. Monospace is
for exact IDs, codes and payloads, not ordinary explanation.

### Spacing and geometry

Use a 4 px base and the repeated steps 8, 12, 16, 24 and 32. Main content padding
is 32 px on desktop and 16 px on mobile. Typical section gaps are 24–28 px and
panel padding 20–24 px. Use the existing `--radius: 0.7rem` and derived radii.
Avoid nested metric cards, gratuitous shadows and ornamental borders.

Studio uses a two-level top bar and content capped at 1680 px.
Global navigation fits narrow screens; account utilities live in a shared Sheet.
Investigation and Settings tabs use the shared line variant with 32 px desktop
controls and 40 px mobile targets. Use the shared Button defaults (36 px), or
32 px small/utility actions. Avoid oversized minimum-height and text-size
overrides; dense desktop controls keep larger mobile hit areas when needed.
Buttons use intrinsic width by default, including inside grid forms. Opt into
`w-full` explicitly when the layout calls for a full-width action. Tables allow
rows to grow for results and long identifiers. Mobile run summaries use a
semantic list rather than hiding essential values in a wide table.

Studio uses shared `StudioChrome`, `StudioWorkspace`, `StudioProcessPane` and
`StudioEvidenceList` presentation primitives. The public landing uses independent
process diagrams rather than recreating Studio. Both consume shared controls and
tokens. Keep synthetic disclosures visible and preserve actual Studio query/error states.

## Component ownership

[Shared exports](../packages/ui/src/index.tsx) are authoritative. Import reusable
controls from `@flowmark/ui`: Button, Card, Table, Badge, Select, Input,
Breadcrumb, Tabs, Sheet, Dialog, Command, Accordion, Alert, Skeleton, Pagination and chart
primitives. Keep `FlowmarkMark` and the wordmark accent dot.

Use a Card for one coherent data panel. Open sections and metric strips can use
semantic HTML and structural dividers. Workflow summaries, result highlights,
run lists and Overview composition belong to `apps/dashboard`.
`RunSnapshot` is a shared product presentation for identity/status, results,
milestones and payload inspection. The dashboard owns the projection from recorded
events. This component performs no fetching and owns no SDK, API, persistence or
business-outcome classification. Add a primitive
to `packages/ui` only when missing reusable behavior warrants it. Do not create
an app-local UI kit or thin wrappers around every semantic element.

Examples:

```tsx
import { Badge, Button, TabsList } from "@flowmark/ui"

<Badge variant="success">Completed</Badge>
<Button variant="outline" size="sm">Refresh</Button>
<TabsList variant="line" aria-label="Run investigation sections">
  {/* Shared TabsTrigger components */}
</TabsList>
```

Most icons are neutral Lucide icons at 16 px. Decorative icons are hidden from
assistive technology. Navigation and evidence use real links with visible focus.
Keep appearance, project settings and documentation accessible without competing
with the evidence behind a cited case.

### shadcn workflow

The shared registry and dashboard metadata use the `base-rhea` preset, neutral
base and CSS variables. The shared registry points to the dashboard's Tailwind 3
configuration and token stylesheet as its reference. This is authoring metadata,
not a runtime theme or permission to regenerate existing components.

Installed implementations remain the source of truth: Base UI supplies the
interactive controls and Radix Slot supports existing `asChild` composition.
Inspect existing implementations and state attributes before using the CLI.
Do not overwrite the component collection from a preset. Dashboard/harness use
Tailwind 3; web/docs use Tailwind 4. Verify affected consumers when changing a
shared primitive; do not upgrade styling frameworks for a dashboard redesign.

## Information hierarchy and data scope

Preserve the selection, denominator and return link when reusing reads in a
citation or comparison. Label the exact UTC start window and distinguish
recorded completion from reported business outcomes. Use server-provided
percentiles and keep missing denominators or baselines visible.

Coverage distinguishes stored observations, fixture checks and unknown
answerability. Release evaluation displays the cited build and contrary cases.
A deployment receipt records a report, and peer comparisons describe the
selected population. Keep historical, diff-affected and mapping-uncertain
cases distinguishable.

## Interaction and verification

Keep primary filters visible and advanced filters in a labelled disclosure.
Applied values remain visible when advanced controls are collapsed. Never turn a
request error into a zero count, empty chart or apparently successful fallback.
Distinguish loading, no project data, no matches, missing result, missing baseline
and failed requests. An empty project gets a concrete setup path, not perpetual
loading tiles.

Charts use units, UTC labels and named series. Distinguish median and p95 with
line style as well as color. Null duration gaps remain gaps. Daily values are
available through an accessible disclosure. Diagnostic bar charts retain tables.

Verify desktop, laptop, mobile, both themes, keyboard/focus, Sheet dismissal,
long identifiers, zoom/reflow and reduced motion. Preserve layout during refresh
and retain explicit errors. Target WCAG AA text contrast. Use the pinned pnpm
commands in the [dashboard README](../apps/dashboard/README.md).

## Product landing direction

Lead with the promise in the [product definition](product.md). Show repository context and runtime history feeding the next code change in a simple diagram. Show the current change read and its evidence limits. Preserve the existing waitlist, accessibility, loading and delivery error states.

## Studio workspace, authentication and setup

Use the landing's neutral charcoal and restrained lime in real application
surfaces, with the existing light/system preferences preserved. Workspace
headings may use 30–40 px editorial type. Dense execution rows use 13–14 px for
identity and 10–12 px for secondary metadata; keep long explanations readable.
Separate reported lifecycle, business results and absent confirmations.

Studio's primary navigation is **Connections**, **Evidence** and **Coverage**.
The project switcher and command palette stay available. Account settings,
appearance, setup help and sign-out belong to the account Sheet.

- **Connections** shows repository and environment setup and the agent grant.
  Distinguish prepared bootstrap files, an opened pull request and a verified
  diagnostic read.
- **Evidence** shows recorded executions and cited samples. Keep the project,
  revision class, selection and return destination across drill-downs. Search
  groups retain their project scope. Discourage widening the selected evidence
  silently when a read is unavailable.
- **Coverage** shows cold start and stored question exceptions. Keep the question
  and revision visible. Only link a recorded repair pull request. Revoked and
  forbidden access provide a path back to Connections without exposing evidence.

Authentication pairs a focused form with the product story. Setup uses a
five-step rail, compact mobile progress, a distinct content panel and real
loading/error states. Each step change focuses its heading. Code panels use the
shared copy controls and the validated API origin. Existing-key evidence does
not mean the application is installed, and copied instructions never mean an
agent is connected. The completed user's setup guide is a local walkthrough,
not a reset of their saved onboarding state.
