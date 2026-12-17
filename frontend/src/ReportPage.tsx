import type { ReactNode } from "react";

const TOC = [
  { id: "overview", label: "01 · Overview" },
  { id: "architecture", label: "02 · Architecture" },
  { id: "data-engineering", label: "03 · Data engineering" },
  { id: "flaml", label: "04 · FLAML search" },
  { id: "codegen", label: "05 · Studio codegen" },
  { id: "robustness", label: "06 · Robustness" },
  { id: "metrics", label: "07 · Metrics" },
  { id: "limitations", label: "08 · Limitations" },
  { id: "stack", label: "09 · Stack & layout" },
];

function Section({
  id,
  index,
  title,
  lede,
  children,
}: {
  id: string;
  index: string;
  title: string;
  lede?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-24 border-t border-line pt-9 first:border-0 first:pt-0">
      <p className="eyebrow text-accent">{index}</p>
      <h2 id={`${id}-heading`} className="mt-2 font-display text-4xl leading-[1.02] text-ink sm:text-[2.6rem]">
        {title}
      </h2>
      {lede ? <p className="mt-4 max-w-3xl text-pretty text-base leading-relaxed text-ink-soft">{lede}</p> : null}
      <div className="report-prose mt-6 space-y-5">{children}</div>
    </section>
  );
}

function Bullet({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="mt-[0.55rem] size-1.5 shrink-0 rounded-full bg-accent" />
      <span>{children}</span>
    </li>
  );
}

function Callout({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-accent/15 bg-accent-soft/45 px-5 py-4 text-sm leading-relaxed text-ink">
      <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-accent-deep">
        {label}
      </p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

interface FlowNode {
  step: string;
  title: string;
  body: string;
  output: string;
  tone: "normal" | "accent";
}

const FLOW: FlowNode[] = [
  {
    step: "01",
    title: "React client",
    body: "The browser validates the CSV, keeps the form state and uploads a multipart request to FastAPI.",
    output: "POST /api/pipeline/start",
    tone: "normal",
  },
  {
    step: "02",
    title: "FastAPI session",
    body: "The API checks the size limit (50 MB), stores the raw CSV and starts the run with a fresh session id.",
    output: "session id · SSE event log",
    tone: "normal",
  },
  {
    step: "03",
    title: "LangGraph StateGraph",
    body: "A shared typed state carries the dataframe profile, benchmark result and generated code between three nodes.",
    output: "NexusState TypedDict",
    tone: "accent",
  },
  {
    step: "04",
    title: "Agent 1 · Data engineering",
    body: "Cleans the dataset deterministically and writes an auditable cleaning report with every drop reason.",
    output: "clean_data/<session>.csv",
    tone: "normal",
  },
  {
    step: "05",
    title: "Agent 2 · FLAML search",
    body: "Benchmarks real candidate estimators on the training split, scores the winner on the holdout and explains it.",
    output: "leaderboard · config · metrics",
    tone: "normal",
  },
  {
    step: "06",
    title: "Agent 3 · Studio codegen",
    body: "Writes a standalone Streamlit studio, validates its syntax and required calls, and serves it for preview.",
    output: "generated_apps/auto_dashboard.py",
    tone: "normal",
  },
];

const FAILURES = [
  {
    failure: "No Gemini API key",
    behaviour: "The justification becomes a deterministic summary of the measured numbers. The studio uses the built-in fallback template.",
  },
  {
    failure: "One Gemini model is unavailable or rate-limited",
    behaviour: "The request retries with the next configured model (the configured fast model, then safe fallback models). If every model fails, the deterministic summary runs and the result shows the exact API error.",
  },
  {
    failure: "Gemini returns malformed or incomplete code",
    behaviour: "The validator repairs safe issues (code fences, capped input keywords) and sends the exact problems back to Gemini for a full rewrite, up to 3 attempts. The built-in template runs only if every attempt fails, and the result states why.",
  },
  {
    failure: "FLAML raises an error or returns no model",
    behaviour: "A scikit-learn Random Forest baseline is trained on the same split. The result flags the fallback and records the reason.",
  },
  {
    failure: "Requested target column is missing",
    behaviour: "The pipeline stops with an explicit error that names the available columns. No silent guess is made.",
  },
  {
    failure: "Single-class target, too few rows, or empty CSV",
    behaviour: "A clear error is sent through the SSE error event and shown in the interface. The run does not continue with bad data.",
  },
  {
    failure: "Live event stream is blocked or dropped",
    behaviour: "The frontend switches to polling the results endpoint every two seconds until the run finishes.",
  },
  {
    failure: "The generated Streamlit app cannot start in preview",
    behaviour: "The preview endpoint returns the error. The script and the download link remain available.",
  },
];

const METRICS = [
  { metric: "accuracy", scope: "Classification", meaning: "Share of holdout rows classified correctly." },
  { metric: "precision_weighted", scope: "Classification", meaning: "Precision per class, weighted by support." },
  { metric: "recall_weighted", scope: "Classification", meaning: "Recall per class, weighted by support." },
  { metric: "f1_weighted", scope: "Classification", meaning: "Harmonic mean of weighted precision and recall." },
  { metric: "roc_auc", scope: "Classification", meaning: "Ranking quality when the model exposes probabilities." },
  { metric: "r2", scope: "Regression", meaning: "Share of variance in the target explained on holdout." },
  { metric: "mae", scope: "Regression", meaning: "Average absolute error in target units." },
  { metric: "rmse", scope: "Regression", meaning: "Square root of mean squared error; penalises large misses." },
];

export default function ReportPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line/80 bg-paper/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <a href="/" className="group flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex size-9 items-center justify-center rounded-xl bg-ink font-display text-xl leading-none text-paper shadow-soft"
            >
              N
            </span>
            <div>
              <p className="font-display text-xl leading-none tracking-tight text-ink">Nexus AutoML</p>
              <p className="mt-1 hidden font-mono text-[10px] uppercase tracking-[0.16em] text-ink-soft sm:block">
                Architecture &amp; method report
              </p>
            </div>
          </a>
          <a href="/" className="ghost-button text-xs sm:text-sm">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5">
              <path d="M19 12H5m0 0 6-6m-6 6 6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Open the studio
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <div className="tile animate-fade-up overflow-hidden p-7 sm:p-10">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <p className="eyebrow text-accent">Architecture report</p>
              <h1 className="mt-3 max-w-4xl font-display text-5xl leading-[0.95] tracking-[-0.015em] text-ink sm:text-6xl">
                How this works{" "}
                <span className="italic text-accent">behind the scenes</span>
              </h1>
              <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft">
                This report explains the full pipeline: what each agent does, why FLAML is used
                for model selection, how the generated studio is validated, and which fallbacks
                keep the system reliable when a dependency fails.
              </p>
            </div>
            <div className="lg:col-span-4">
              <div className="grid grid-cols-2 gap-3">
                {[
                  { k: "Stages", v: "3 agents" },
                  { k: "Search", v: "FLAML AutoML" },
                  { k: "Runtime", v: "CPU only" },
                  { k: "LLM role", v: "Explain + write" },
                ].map((item) => (
                  <div key={item.k} className="tile-quiet px-4 py-3">
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-soft">{item.k}</p>
                    <p className="mt-1 text-sm font-semibold text-ink">{item.v}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-12">
          <aside className="hidden lg:col-span-3 lg:block">
            <nav aria-label="Report contents" className="sticky top-24 rounded-3xl border border-line bg-sheet/70 p-5 shadow-soft">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-soft">Contents</p>
              <ul className="mt-3 space-y-1.5">
                {TOC.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="block rounded-lg px-2 py-1.5 text-xs text-ink-soft transition-colors hover:bg-paper hover:text-ink"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
              <div className="mt-5 rounded-2xl border border-line bg-paper/60 p-3.5 text-[11px] leading-relaxed text-ink-soft">
                Key claim: the LLM never selects the model. Selection comes from a measured
                benchmark.
              </div>
            </nav>
          </aside>

          <div className="tile space-y-10 p-6 sm:p-9 lg:col-span-9">
            <Section
              id="overview"
              index="01 · Overview"
              title="One CSV in, one evidence-backed studio out"
              lede="Nexus AutoML turns a raw CSV file and a short business objective into a benchmarked model and a downloadable Streamlit prediction app."
            >
              <p>
                The system is a decoupled full-stack application. A <strong>FastAPI</strong>{" "}
                backend orchestrates three agents with <strong>LangGraph</strong> and runs model
                search with <strong>FLAML</strong>. A <strong>React + TypeScript</strong> frontend
                collects the dataset, streams run progress over Server-Sent Events, and presents
                the results.
              </p>
              <p>
                The central design claim of this build is simple:{" "}
                <strong>algorithm selection is empirical, not guessed.</strong> The language model
                never chooses a model from dataset dimensions or a prompt alone. FLAML fits real
                candidate estimators under a strict wall-clock budget, and the language model is
                limited to two bounded jobs:
              </p>
              <ul>
                <Bullet>Explain the measured benchmark in plain language.</Bullet>
                <Bullet>Write the deployment studio from the measured facts, with a tested fallback if generation fails.</Bullet>
              </ul>
              <Callout label="Why this matters">
                A model name in the output is always backed by a recorded loss, a winning
                configuration, and holdout metrics that you can inspect in the results dashboard.
              </Callout>
            </Section>

            <Section
              id="architecture"
              index="02 · Architecture"
              title="Request flow, end to end"
              lede="Every run moves through the same six steps. Each step writes its output to a known location inside the backend workspace."
            >
              <figure className="not-prose">
                <ol className="relative space-y-3 border-l-2 border-dashed border-line pl-6 sm:ml-3">
                  {FLOW.map((node) => (
                    <li key={node.step} className="relative">
                      <span
                        aria-hidden="true"
                        className={`absolute -left-[2.15rem] top-5 flex size-6 items-center justify-center rounded-full border text-[10px] font-semibold ${
                          node.tone === "accent"
                            ? "border-accent bg-accent text-sheet"
                            : "border-line bg-sheet text-ink"
                        }`}
                      >
                        {node.step}
                      </span>
                      <div className="tile-quiet px-4 py-3.5 sm:px-5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h3 className="text-sm font-semibold text-ink">{node.title}</h3>
                          <span className="font-mono text-[11px] text-ink-soft">{node.output}</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{node.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <figcaption className="mt-4 text-xs leading-relaxed text-ink-soft">
                  The LangGraph graph runs data_engineering → flaml_benchmark →
                  dashboard_generation. Conditional edges end the run as soon as a node records an
                  error.
                </figcaption>
              </figure>

              <p>
                Progress reaches the browser over an <strong>SSE stream</strong>. If the stream is
                unavailable, the frontend falls back to polling the results endpoint. The backend
                keeps an event log per session, so a reconnect replays earlier events first.
              </p>
              <p>
                The agents share a single typed state object, <code>NexusState</code>. Agent 1
                writes the cleaned dataset path and profile. Agent 2 adds the target column, task
                type, winning estimator, configuration, benchmark summary, and justification.
                Agent 3 adds the generated source code.
              </p>
            </Section>

            <Section
              id="data-engineering"
              index="03 · Agent 1"
              title="Deterministic data engineering"
              lede="Cleaning must be auditable. Agent 1 uses fixed rules, not a language model, so the same CSV always receives the same treatment."
            >
              <ul>
                <Bullet>
                  <strong>Numeric-like coercion.</strong> Text columns such as <code>" 42.5 "</code>,{" "}
                  <code>"$1,200"</code> or <code>"12%"</code> are detected, cleaned and converted to
                  numbers when the conversion is consistent.
                </Bullet>
                <Bullet>
                  <strong>Empty column removal.</strong> Columns with no values are dropped and
                  listed in the audit.
                </Bullet>
                <Bullet>
                  <strong>Missingness guardrail.</strong> Any feature that is more than 60% empty is
                  dropped and reported with its exact missing percentage.
                </Bullet>
                <Bullet>
                  <strong>Identifier guardrail.</strong> High-cardinality, identifier-like columns are
                  dropped with the uniqueness ratio as evidence. An ID cannot act as a predictive
                  feature.
                </Bullet>
                <Bullet>
                  <strong>Safe imputation.</strong> Numeric gaps are filled with the median and
                  categorical gaps with the mode. The target column is never imputed.
                </Bullet>
                <Bullet>
                  <strong>Target-safe row removal.</strong> Rows are dropped only when the target
                  itself is missing, and only after feature imputation.
                </Bullet>
              </ul>
              <p>
                The result is saved as <code>clean_data/&lt;session&gt;.csv</code> and shown in the{" "}
                <strong>Data Engineering Audit</strong> tab: raw and cleaned shapes, dropped
                columns with reasons, coerced columns, feature inventory, and sample rows.
              </p>
            </Section>

            <Section
              id="flaml"
              index="04 · Agent 2"
              title="FLAML empirical search — and why FLAML"
              lede="FLAML (Fast and Lightweight AutoML) searches real estimators under a time budget. That budget-aware search is exactly what this pipeline needs."
            >
              <div className="not-prose grid gap-3 sm:grid-cols-2">
                {[
                  {
                    t: "Budget-aware by design",
                    b: "The time budget is a first-class input. A 5–120s window (30s default) gives FLAML room to tune and compare several learners on a CPU.",
                  },
                  {
                    t: "Measured, not asserted",
                    b: "Each candidate gets a real loss on the training split. The winner is the estimator with the best measured result.",
                  },
                  {
                    t: "Broad learner coverage",
                    b: "Gradient-boosted trees, forests, extra trees and linear models compete on the same data and metric.",
                  },
                  {
                    t: "A built-in leaderboard",
                    b: "FLAML reports the best loss and configuration per estimator, so the dashboard can show the full comparison.",
                  },
                  {
                    t: "Lightweight on CPU",
                    b: "No GPU is required. This keeps demos and thesis runs reproducible on a standard laptop.",
                  },
                  {
                    t: "No LLM in the loop",
                    b: "The language model cannot bias model selection. It only explains results that FLAML already measured.",
                  },
                ].map((card) => (
                  <div key={card.t} className="rounded-2xl border border-line bg-paper/45 p-4">
                    <p className="text-sm font-semibold text-ink">{card.t}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{card.b}</p>
                  </div>
                ))}
              </div>

              <h3 className="font-display text-2xl leading-none text-ink">Inside the search</h3>
              <ol className="report-prose list-none space-y-3 counter-reset-none">
                {[
                  ["Target resolution", "The target column comes from the user, or is inferred from the column names and the business intent."],
                  ["Task inference", "The target type and intent decide classification or regression. A minimum of 25 usable rows and at least two classes for classification are required."],
                  ["Encoding and split", "Categorical features are encoded consistently. The data is split 75/25 with a fixed seed (42), stratified for classification when class counts allow."],
                  ["FLAML AutoML fit", "flaml.AutoML is fitted on the training split with the chosen metric, the time budget, the installed estimator list, early stopping and a fixed seed. With at least 150 training rows (and 5+ rows per class), the winner is selected by 5-fold CV inside the training split; otherwise FLAML uses its own split."],
                  ["Candidate estimators", "LightGBM (if installed), Random Forest, Extra Trees, XGBoost (if installed), and L1 Logistic Regression for classification. Random Forest is always present, so the list is never empty."],
                  ["Holdout evaluation", "The winning estimator predicts on the untouched test split. Metrics and probabilities are computed there, not on training data."],
                  ["Leaderboard and config", "Best loss, best configuration per estimator and the winning configuration are extracted, sanitised and returned in the result."],
                  ["Grounded explanation", "Gemini explains the measured numbers when a key is present. Without a key or on API failure, a deterministic summary is built from the same numbers."],
                ].map(([title, body], index) => (
                  <li key={title} className="flex gap-3">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-sheet font-mono text-[10px] font-semibold text-accent">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span>
                      <strong>{title}.</strong> {body}
                    </span>
                  </li>
                ))}
              </ol>
              <p>
                The optimised metric is <code>accuracy</code> for classification and{" "}
                <code>r2</code> for regression. The winning estimator is saved as{" "}
                <code>winning_algorithm</code> and becomes the model embedded in the generated
                studio.
              </p>
            </Section>

            <Section
              id="codegen"
              index="05 · Agent 3"
              title="Validated studio generation"
              lede="Agent 3 writes a standalone Streamlit application that embeds the winning estimator, its configuration, the feature schema and the cleaned dataset path."
            >
              <p>
                With a Gemini key available, the model writes the studio from a detailed prompt
                that includes the measured facts. Gemini is the primary generator; the built-in
                template is only a fallback. Every response passes an automatic repair and
                validation gate before it is accepted:
              </p>
              <ul>
                <Bullet>Markdown code fences and surrounding prose are trimmed so only Python source remains.</Bullet>
                <Bullet>Capped input keywords (<code>min_value</code> / <code>max_value</code> on input widgets) are removed automatically instead of rejecting the file.</Bullet>
                <Bullet>The source must parse as valid Python with <code>ast.parse</code>, import Streamlit, read the dataset, call <code>predict</code>, and embed the target column name.</Bullet>
                <Bullet>If checks still fail, the exact problems and the previous draft go back to Gemini for a corrected full file, up to 3 attempts.</Bullet>
                <Bullet>Only when Gemini is unavailable or all attempts fail does the built-in template run. The result states the exact reason.</Bullet>
              </ul>
              <p>The generated studio is built to be genuinely usable:</p>
              <ul>
                <Bullet>
                  <strong>Uncapped numeric inputs.</strong> Sliders or numeric fields do not impose
                  arbitrary minimum or maximum limits, so you can test values outside the training
                  range.
                </Bullet>
                <Bullet>
                  <strong>Encoder-safe categorical handling.</strong> Categories are mapped with a
                  known encoder so unseen or reordered categories do not break prediction.
                </Bullet>
                <Bullet>
                  <strong>Model resilience.</strong> If the winning estimator library or its
                  parameters are unavailable inside the studio, it falls back to a Random Forest on
                  the same split.
                </Bullet>
                <Bullet>
                  <strong>Diagnostics.</strong> The studio reports holdout metrics and renders a
                  confusion matrix and ROC curve for classification, or predicted-versus-actual and
                  residual charts for regression. It also shows feature importance, target
                  distribution and a correlation heatmap.
                </Bullet>
              </ul>
              <p>
                The dashboard supports three ways to use the artifact: view the source, preview it
                in an embedded Streamlit instance started on a free local port, or download the{" "}
                <code>.py</code> file and the cleaned dataset. The preview is meant for local use
                and stops when the backend stops.
              </p>
            </Section>

            <Section
              id="robustness"
              index="06 · Robustness"
              title="Failure handling and guarantees"
              lede="A demo or thesis defense should not fail because of one flaky API call. Each external dependency has a deterministic path that keeps the run useful."
            >
              <div className="not-prose overflow-x-auto rounded-2xl border border-line">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-paper/60 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-soft">
                      <th scope="col" className="px-4 py-3 font-semibold">If this happens</th>
                      <th scope="col" className="px-4 py-3 font-semibold">The system does this</th>
                    </tr>
                  </thead>
                  <tbody>
                    {FAILURES.map((row) => (
                      <tr key={row.failure} className="border-b border-line last:border-0">
                        <td className="w-[38%] px-4 py-3 align-top text-xs font-medium text-ink">{row.failure}</td>
                        <td className="px-4 py-3 align-top text-xs leading-relaxed text-ink-soft">{row.behaviour}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3 className="font-display text-2xl leading-none text-ink">Design guarantees</h3>
              <ul>
                <Bullet>
                  <strong>Evidence over intuition.</strong> Model choice, configuration and metrics
                  come from a real benchmark on a held-out split.
                </Bullet>
                <Bullet>
                  <strong>Bounded LLM influence.</strong> The LLM explains results and drafts code.
                  It does not choose the algorithm or modify metrics.
                </Bullet>
                <Bullet>
                  <strong>Auditable cleaning.</strong> Every removed column is reported with a
                  numeric reason, and the cleaned CSV is available for download.
                </Bullet>
                <Bullet>
                  <strong>Reproducibility.</strong> Fixed seed 42, a persisted cleaned dataset, a
                  persisted result file per session, and a 75/25 split for every run.
                </Bullet>
                <Bullet>
                  <strong>Safe uploads.</strong> The API enforces a 50 MB limit, checks the CSV
                  before running, and allows only configured origins through CORS.
                </Bullet>
                <Bullet>
                  <strong>Live progress with a safety net.</strong> SSE with replay and keep-alive,
                  automatic fallback to polling, and a terminal error event that the interface
                  always surfaces.
                </Bullet>
              </ul>
            </Section>

            <Section
              id="metrics"
              index="07 · Metrics"
              title="What gets measured"
              lede="The benchmark optimises one primary metric and reports a broader holdout set so you can judge the result from more than one angle."
            >
              <div className="not-prose overflow-x-auto rounded-2xl border border-line">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-paper/60 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-soft">
                      <th scope="col" className="px-4 py-3 font-semibold">Metric</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Applies to</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Meaning</th>
                    </tr>
                  </thead>
                  <tbody>
                    {METRICS.map((row) => (
                      <tr key={row.metric} className="border-b border-line last:border-0">
                        <td className="px-4 py-2.5 font-mono text-xs text-ink">{row.metric}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-soft">{row.scope}</td>
                        <td className="px-4 py-2.5 text-xs leading-relaxed text-ink-soft">{row.meaning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                All holdout metrics are computed on the same untouched 25% split. ROC-AUC is
                included only when the winning estimator exposes class probabilities.
              </p>
            </Section>

            <Section
              id="limitations"
              index="08 · Limitations"
              title="Scope and honest limits"
              lede="These limits are stated openly so the results are read with the right expectations."
            >
              <ul>
                <Bullet>
                  <strong>Finite search window.</strong> A 5–120 second budget (30s default) still
                  explores only part of the hyperparameter space. A longer budget can find better
                  configurations.
                </Bullet>
                <Bullet>
                  <strong>Single reported holdout split.</strong> Reported metrics come from one
                  75/25 split. Model selection uses 5-fold CV inside the training split when the
                  data allows it, but there is no nested CV. Metrics can vary with the split,
                  especially on small datasets.
                </Bullet>
                <Bullet>
                  <strong>Validation, not execution.</strong> Generated studio code is repaired and
                  checked with <code>ast.parse</code> and required-call checks. It is not executed
                  automatically during validation, so the preview and manual run remain the final
                  confirmation.
                </Bullet>
                <Bullet>
                  <strong>Tabular CSV focus.</strong> The pipeline targets structured tabular data.
                  It is not designed for images, text corpora or time-series forecasting.
                </Bullet>
              </ul>
            </Section>

            <Section
              id="stack"
              index="09 · Stack & layout"
              title="Technology and project map"
              lede="The project is split into a backend service, a frontend application, and a generated artifact that runs on its own."
            >
              <div className="not-prose grid gap-3 sm:grid-cols-2">
                {[
                  {
                    t: "Backend",
                    b: "FastAPI, Uvicorn, LangGraph, LangChain Google GenAI, FLAML, scikit-learn, LightGBM, XGBoost, pandas, NumPy, matplotlib, seaborn, pydantic-settings.",
                  },
                  {
                    t: "Frontend",
                    b: "React 18, TypeScript, Vite 6, Tailwind CSS 4. This report page and the main studio share one design system.",
                  },
                  {
                    t: "Generated artifact",
                    b: "Streamlit, scikit-learn, pandas and seaborn. A single Python file plus the cleaned CSV.",
                  },
                  {
                    t: "API surface",
                    b: "/api/pipeline/start, /stream/{id}, /results/{id}, /download/{id}, /preview/{id}, /artifacts/{id}/cleaned, and /api/health.",
                  },
                ].map((item) => (
                  <div key={item.t} className="rounded-2xl border border-line bg-paper/45 p-4">
                    <p className="text-sm font-semibold text-ink">{item.t}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{item.b}</p>
                  </div>
                ))}
              </div>
              <p>
                The backend writes run artifacts to <code>backend/workspace/</code>:{" "}
                <code>raw_data</code>, <code>clean_data</code>, <code>generated_apps</code>,{" "}
                <code>results</code> and <code>logs</code>. Runtime data is excluded from Git, so
                the repository holds only source and configuration.
              </p>
              <Callout label="In one sentence">
                Nexus AutoML replaces guessed model selection with a measured FLAML benchmark,
                then uses a bounded language model to explain the evidence and ship a validated
                prediction studio.
              </Callout>
            </Section>
          </div>
        </div>
      </main>

      <footer className="mt-10 border-t border-line bg-sheet/60">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 font-mono text-[11px] text-ink-soft sm:px-6">
          <p>Nexus AutoML · Architecture &amp; method report</p>
          <a href="/" className="text-accent underline-offset-4 transition-colors hover:text-accent-deep hover:underline">
            Back to the studio
          </a>
        </div>
      </footer>
    </div>
  );
}
