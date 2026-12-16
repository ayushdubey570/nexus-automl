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
    body: "Deterministic cleaning: numeric-like coercion, missingness and ID guardrails.",
  },
  {
    agent: "02",
    title: "FLAML Empirical Search",
    body: "Real estimators benchmarked under a wall-clock budget — no guessing.",
  },
  {
    agent: "03",
    title: "Dashboard Codegen",
    body: "A standalone Streamlit studio, validated before it reaches you.",
  },
];

function GeoMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden="true"
      className={className}
      fill="none"
    >
      <circle cx="44" cy="46" r="36" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M44 46h36a36 36 0 0 1-36 36V46Z"
        fill="var(--color-accent)"
        stroke="none"
      />
      <rect x="76" y="76" width="34" height="34" stroke="currentColor" strokeWidth="1.5" />
      <path d="M76 76h34L76 110V76Z" fill="currentColor" opacity="0.9" />
    </svg>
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
      <header className="sticky top-0 z-20 border-b-[1.5px] border-ink bg-paper/90 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex size-9 items-center justify-center border-[1.5px] border-ink bg-ink font-display text-xl leading-none text-paper"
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
              <span aria-hidden="true" className="size-1.5 bg-moss" />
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
              className="mb-6 flex items-start gap-3 border-[1.5px] border-danger bg-sheet px-4 py-3 text-sm text-danger shadow-[3px_3px_0_0_var(--color-danger)]"
            >
              <span aria-hidden="true" className="font-mono font-semibold">!</span>
              <div className="min-w-0">
                <p className="font-semibold">Pipeline error</p>
                <p className="mt-0.5 break-words text-sm opacity-90">{error}</p>
              </div>
            </div>
          ) : null}
        </div>

        {view === "upload" ? (
          <div className="space-y-5">
            <section className="grid gap-5 lg:grid-cols-12">
              <div className="tile flex flex-col justify-between gap-8 p-6 sm:p-9 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-ink-soft">
                    <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
                    CPU-friendly · no GPU required
                  </p>
                  <p className="font-mono text-[11px] text-ink-soft">
                    CSV → agents → studio
                  </p>
                </div>

                <div>
                  <h1 className="max-w-2xl font-display text-5xl leading-[0.95] tracking-[-0.01em] text-ink sm:text-6xl lg:text-7xl">
                    From raw CSV to a{" "}
                    <span className="italic text-accent">benchmarked studio</span>
                  </h1>
                  <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft">
                    Three agents clean your data, let FLAML empirically search real estimators,
                    then generate a standalone Streamlit app with uncapped prediction inputs.
                    No static algorithm tables, no guesswork.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-ink/15 pt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">
                  <span>01 · Data engineering</span>
                  <span>02 · FLAML search</span>
                  <span>03 · Dashboard codegen</span>
                </div>
              </div>

              <div className="tile-dark relative flex flex-col justify-between gap-5 overflow-hidden p-6 lg:col-span-4">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-paper/60">
                    Empirical, not guessed
                  </p>
                  <span aria-hidden="true" className="font-mono text-[11px] text-paper/60">
                    NX—01
                  </span>
                </div>
                <GeoMark className="h-40 w-40 self-end text-paper" />
                <div>
                  <p className="font-display text-3xl leading-none">
                    Real models.
                    <br />
                    <span className="italic text-accent">Measured results.</span>
                  </p>
                  <p className="mt-3 font-mono text-[11px] leading-relaxed text-paper/60">
                    3 agents · 1 CSV · 0 canned leaderboards
                  </p>
                </div>
              </div>
            </section>

            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <UploadForm busy={submitting} error={error} onSubmit={handleSubmit} />
              </div>

              <aside className="grid content-start gap-5 lg:col-span-5">
                <div className="tile p-5 sm:p-6">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="font-display text-3xl leading-none text-ink">
                      Agent architecture
                    </h2>
                    <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">
                      3 stages
                    </span>
                  </div>
                  <ol className="mt-5">
                    {AGENTS.map((agent, index) => (
                      <li
                        key={agent.agent}
                        className={`flex gap-4 py-4 ${
                          index === 0 ? "" : "border-t border-ink/15"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="flex size-9 shrink-0 items-center justify-center border-[1.5px] border-ink bg-paper font-mono text-xs font-semibold text-ink"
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

                <div className="tile p-5 sm:p-6">
                  <h2 className="font-display text-3xl leading-none text-ink">
                    What happens next
                  </h2>
                  <ul className="mt-4 space-y-3 text-xs leading-relaxed text-ink-soft">
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-accent" />
                      Cleaning report with every dropped column and reason.
                    </li>
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-accent" />
                      FLAML leaderboard, winning config and holdout metrics.
                    </li>
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-accent" />
                      LLM justification grounded in the measured numbers.
                    </li>
                    <li className="flex gap-3">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-accent" />
                      Downloadable{" "}
                      <span className="font-mono text-ink">auto_dashboard.py</span>.
                    </li>
                  </ul>
                  <div className="mt-5 border-l-[3px] border-accent bg-accent-soft/60 px-3.5 py-3 text-[11px] leading-relaxed text-ink">
                    <span className="font-mono font-semibold uppercase tracking-[0.12em]">
                      Tip —{" "}
                    </span>
                    keep the FLAML budget near 12s for snappy demos; raise it to 30s for
                    a deeper search.
                  </div>
                </div>
              </aside>
            </div>
          </div>
        ) : null}

        {view === "running" && sessionId ? (
          <div className="mx-auto max-w-3xl space-y-6">
            <div>
              <p className="eyebrow text-accent">Agent pipeline</p>
              <h1 className="mt-2 font-display text-4xl leading-none text-ink sm:text-5xl">
                Benchmarking your dataset
              </h1>
              <p className="mt-3 text-sm text-ink-soft">
                Agent 1 cleans, Agent 2 runs the FLAML search, Agent 3 writes the studio.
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

      <footer className="border-t-[1.5px] border-ink py-5">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 font-mono text-[11px] text-ink-soft sm:px-6">
          <p>Nexus AutoML — empirical search with FLAML + LangGraph, explanations via Gemini.</p>
          <p>FastAPI · React · Vite · Tailwind</p>
        </div>
      </footer>
    </div>
  );
}
