import { useCallback, useState } from "react";
import { startPipeline, type PipelineResult } from "./api/client";
import PipelineProgress from "./components/PipelineProgress";
import ResultsDashboard from "./components/ResultsDashboard";
import UploadForm, { type UploadSubmission } from "./components/UploadForm";

type View = "upload" | "running" | "results";

const AGENTS = [
  {
    agent: "01",
    title: "Data Engineering",
    body: "Deterministic cleaning. Numeric coercion, missingness limits and identifier guardrails with a full audit trail.",
  },
  {
    agent: "02",
    title: "FLAML Empirical Search",
    body: "Real estimators benchmarked under a fixed time budget and scored on a held-out split.",
  },
  {
    agent: "03",
    title: "Dashboard Code Generation",
    body: "A standalone Streamlit studio written, syntax-checked and validated before delivery.",
  },
];

function HeroGeometry() {
  return (
    <svg
      viewBox="0 0 320 320"
      aria-hidden="true"
      className="h-full w-full text-ink/20"
      fill="none"
    >
      <circle cx="170" cy="158" r="118" stroke="currentColor" strokeWidth="1" strokeDasharray="3 7" />
      <circle cx="170" cy="158" r="82" stroke="currentColor" strokeWidth="1" />
      <circle cx="170" cy="158" r="46" stroke="currentColor" strokeWidth="1" />
      <path d="M170 76a82 82 0 0 1 71 123" stroke="var(--color-accent)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="170" cy="158" r="6" fill="var(--color-accent)" />
      <rect x="228" y="214" width="48" height="48" rx="10" stroke="currentColor" strokeWidth="1" />
      <path d="M40 96h34M57 79v34" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <circle cx="268" cy="70" r="4" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

function ReportLink({ className = "" }: { className?: string }) {
  return (
    <a
      href="/report.html"
      target="_blank"
      rel="noreferrer"
      className={`group inline-flex items-center gap-2 font-medium text-accent transition-colors hover:text-accent-deep ${className}`}
    >
      Read the architecture report
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
      >
        <path
          d="M7 17 17 7m0 0H9m8 0v8"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </a>
  );
}

export default function App() {
  const [view, setView] = useState<View>("upload");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = useCallback(async (submission: UploadSubmission) => {
    setSubmitting(true);
    setError(null);
    try {
      const response = await startPipeline({
        file: submission.file,
        intent: submission.intent,
        targetColumn: submission.targetColumn,
        timeBudget: submission.timeBudget,
      });
      setSessionId(response.session_id);
      setView("running");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start the pipeline.");
    } finally {
      setSubmitting(false);
    }
  }, []);

  const handleComplete = useCallback((payload: PipelineResult) => {
    setResult(payload);
    setView("results");
  }, []);

  const handleFailed = useCallback((message: string) => {
    setError(message);
    setSessionId(null);
    setView("upload");
  }, []);

  const handleReset = useCallback(() => {
    setResult(null);
    setSessionId(null);
    setError(null);
    setView("upload");
  }, []);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line/80 bg-paper/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex size-9 items-center justify-center rounded-xl bg-ink font-display text-xl leading-none text-paper shadow-soft"
            >
              N
            </span>
            <div>
              <p className="font-display text-xl leading-none tracking-tight text-ink">
                Nexus AutoML
              </p>
              <p className="mt-1 hidden font-mono text-[10px] uppercase tracking-[0.16em] text-ink-soft sm:block">
                Empirical multi-agent predictive modeling
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="chip whitespace-nowrap">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-moss" />
              FLAML + LangGraph
            </span>
            <span className="hidden chip sm:inline-flex">Thesis build v1.0</span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <div aria-live="polite">
          {view !== "results" && error ? (
            <div
              role="alert"
              className="animate-fade-up mb-6 flex items-start gap-3 rounded-2xl border border-danger/30 bg-sheet px-4 py-3.5 text-sm text-danger shadow-soft"
            >
              <span aria-hidden="true" className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-danger/10 font-mono text-xs font-semibold">
                !
              </span>
              <div className="min-w-0">
                <p className="font-semibold">Pipeline error</p>
                <p className="mt-0.5 break-words text-sm opacity-90">{error}</p>
              </div>
            </div>
          ) : null}
        </div>

        {view === "upload" ? (
          <div className="space-y-5">
            <section className="tile animate-fade-up overflow-hidden p-7 sm:p-10">
              <div className="relative z-10 grid gap-8 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-8">
                  <p className="inline-flex items-center gap-2 rounded-full border border-line bg-paper/70 px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-ink-soft">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
                    CPU-friendly · no GPU required
                  </p>
                  <h1 className="mt-5 max-w-3xl font-display text-5xl leading-[0.95] tracking-[-0.015em] text-ink sm:text-6xl lg:text-7xl">
                    From raw CSV to a{" "}
                    <span className="italic text-accent">benchmarked studio</span>
                  </h1>
                  <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft">
                    Upload a dataset and a business objective. Three agents clean the data with a
                    recorded audit trail, benchmark real candidate models in FLAML under a fixed
                    time budget, then generate a standalone Streamlit prediction studio. Every
                    model choice is measured, never guessed.
                  </p>
                  <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-5 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">
                    <span className="inline-flex items-center gap-2">
                      <span className="font-semibold text-accent">01</span> Data engineering
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span className="font-semibold text-accent">02</span> FLAML search
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span className="font-semibold text-accent">03</span> Studio codegen
                    </span>
                  </div>
                </div>
                <div className="relative hidden h-64 lg:col-span-4 lg:block" aria-hidden="true">
                  <div className="animate-ring absolute inset-0">
                    <HeroGeometry />
                  </div>
                </div>
              </div>
            </section>

            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <UploadForm busy={submitting} error={error} onSubmit={handleSubmit} />
              </div>

              <aside className="grid content-start gap-5 lg:col-span-5">
                <div className="tile tile-hover p-6 sm:p-7">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="font-display text-3xl leading-none text-ink">
                      Agent architecture
                    </h2>
                    <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">
                      3 stages
                    </span>
                  </div>
                  <ol className="mt-5 space-y-3">
                    {AGENTS.map((agent) => (
                      <li
                        key={agent.agent}
                        className="flex gap-4 rounded-2xl border border-line bg-paper/45 p-4 transition-colors hover:border-ink/20 hover:bg-paper/80"
                      >
                        <span
                          aria-hidden="true"
                          className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sheet font-mono text-xs font-semibold text-accent shadow-soft"
                        >
                          {agent.agent}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-ink">{agent.title}</p>
                          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                            {agent.body}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="tile tile-hover p-6 sm:p-7">
                  <h2 className="font-display text-3xl leading-none text-ink">
                    What you receive
                  </h2>
                  <ul className="mt-4 space-y-3 text-xs leading-relaxed text-ink-soft">
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                      A cleaning report that lists every dropped column and the reason for it.
                    </li>
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                      A FLAML leaderboard, the winning configuration and holdout metrics.
                    </li>
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                      A plain-language justification grounded in the measured numbers.
                    </li>
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                      A runnable{" "}
                      <span className="font-mono text-ink">auto_dashboard.py</span> studio with
                      uncapped prediction inputs.
                    </li>
                  </ul>
                  <div className="mt-5 rounded-2xl border border-accent/15 bg-accent-soft/50 px-4 py-3.5 text-[11px] leading-relaxed text-ink">
                    <span className="font-mono font-semibold uppercase tracking-[0.12em] text-accent-deep">
                      Tip —{" "}
                    </span>
                    use 30s for a normal run, 60–120s for a wider search, or 5–10s for a quick
                    check. Larger budgets let FLAML reach more candidate models.
                  </div>
                  <ReportLink className="mt-5 text-xs" />
                </div>
              </aside>
            </div>
          </div>
        ) : null}

        {view === "running" && sessionId ? (
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="animate-fade-up">
              <p className="eyebrow text-accent">Agent pipeline</p>
              <h1 className="mt-2 font-display text-4xl leading-none text-ink sm:text-5xl">
                Benchmarking your dataset
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                Agent 1 cleans and profiles the data. Agent 2 benchmarks real estimators in FLAML.
                Agent 3 writes and validates the studio.
              </p>
            </div>
            <PipelineProgress
              sessionId={sessionId}
              onComplete={handleComplete}
              onFailed={handleFailed}
            />
          </div>
        ) : null}

        {view === "results" && result ? (
          <ResultsDashboard result={result} onReset={handleReset} />
        ) : null}
      </main>

      <footer className="mt-10 border-t border-line bg-sheet/60">
        <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="max-w-xl">
              <p className="font-display text-2xl leading-none text-ink">Nexus AutoML</p>
              <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                Empirical model search with FLAML, orchestration with LangGraph, and grounded
                explanations with Gemini. FastAPI · React · Vite · Tailwind.
              </p>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <ReportLink className="text-sm" />
              <p className="max-w-xs text-[11px] leading-relaxed text-ink-soft sm:text-right">
                Opens a separate page. It explains the architecture, why FLAML is used, and how
                each stage stays robust.
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 font-mono text-[11px] text-ink-soft">
            <p>Thesis build v1.0 · algorithm selection is measured, not guessed.</p>
            <p>© Nexus AutoML</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
