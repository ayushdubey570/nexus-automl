import { useMemo, useState, type ReactNode } from "react";
import {
  cleanedDataUrl,
  downloadUrl,
  startPreview,
  type PipelineResult,
} from "../api/client";

type TabKey = "app" | "benchmark" | "audit";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "app", label: "Generated App & Download" },
  { key: "benchmark", label: "FLAML Benchmark & AI Reasoning" },
  { key: "audit", label: "Data Engineering Audit" },
];

const ESTIMATOR_LABELS: Record<string, string> = {
  lgbm: "LightGBM",
  rf: "Random Forest",
  extra_tree: "Extra Trees",
  xgboost: "XGBoost",
  lrl1: "L1 Logistic Regression",
};

const METRIC_LABELS: Record<string, string> = {
  accuracy: "Holdout accuracy",
  precision_weighted: "Precision (weighted)",
  recall_weighted: "Recall (weighted)",
  f1_weighted: "F1 (weighted)",
  roc_auc: "ROC-AUC",
  r2: "Holdout R²",
  mae: "MAE",
  rmse: "RMSE",
};

const PYTHON_KEYWORDS = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def",
  "del", "elif", "else", "except", "False", "finally", "for", "from", "global",
  "if", "import", "in", "is", "lambda", "None", "nonlocal", "not", "or", "pass",
  "raise", "return", "True", "try", "while", "with", "yield",
]);

const TOKEN_PATTERN =
  /("""[\s\S]*?"""|'''[\s\S]*?'''|#[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function highlightLine(line: string): ReactNode[] {
  if (/^\s*#/.test(line)) {
    return [
      <span key="comment" className="italic text-ink-soft/70">
        {line || " "}
      </span>,
    ];
  }
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  TOKEN_PATTERN.lastIndex = 0;
  while ((match = TOKEN_PATTERN.exec(line)) !== null) {
    if (match.index > cursor) {
      nodes.push(<span key={`plain-${cursor}`}>{line.slice(cursor, match.index)}</span>);
    }
    const token = match[0];
    let className = "text-ink";
    if (token.startsWith("#")) className = "italic text-ink-soft/70";
    else if (/^[rbfuRBFU]?["']/.test(token)) className = "text-moss";
    else if (/^\d/.test(token)) className = "text-ochre";
    else if (PYTHON_KEYWORDS.has(token)) className = "font-semibold text-accent";
    else if (/^[A-Z]/.test(token)) className = "text-cobalt";
    nodes.push(
      <span key={`token-${match.index}`} className={className}>
        {token}
      </span>,
    );
    cursor = match.index + token.length;
  }
  if (cursor < line.length) {
    nodes.push(<span key={`tail-${cursor}`}>{line.slice(cursor)}</span>);
  }
  if (nodes.length === 0) nodes.push(<span key="empty">{" "}</span>);
  return nodes;
}

function CodeViewer({ code }: { code: string }) {
  const lines = useMemo(() => code.split("\n"), [code]);
  return (
    <div className="code-scroll max-h-[34rem] border border-line bg-sheet">
      <pre className="min-w-full py-4 text-ink">
        <code>
          {lines.map((line, index) => (
            <div key={index} className="flex px-4 leading-relaxed hover:bg-paper">
              <span
                aria-hidden="true"
                className="mr-4 w-10 shrink-0 select-none text-right text-ink-soft/50"
              >
                {index + 1}
              </span>
              <span className="whitespace-pre">{highlightLine(line)}</span>
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") {
    return Number.isInteger(value) ? value.toLocaleString() : value.toFixed(4);
  }
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function prettyEstimator(name: string | undefined): string {
  if (!name) return "—";
  return ESTIMATOR_LABELS[name] ?? name;
}

function Kpi({
  label,
  value,
  hint,
  index,
}: {
  label: string;
  value: string;
  hint: string;
  index: string;
}) {
  return (
    <div className="tile-quiet tile-hover p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-soft">
          {label}
        </p>
        <span aria-hidden="true" className="font-mono text-[10px] text-ink-soft/60">
          {index}
        </span>
      </div>
      <p className="mt-2 truncate font-display text-3xl leading-none text-ink" title={value}>
        {value}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">{hint}</p>
    </div>
  );
}

interface ResultsDashboardProps {
  result: PipelineResult;
  onReset: () => void;
}

export default function ResultsDashboard({ result, onReset }: ResultsDashboardProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("app");
  const [copied, setCopied] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const metadata = result.data_metadata ?? {};
  const benchmark = result.benchmark_summary ?? {};
  const code = result.dashboard_code ?? "";
  const metricKey = benchmark.primary_metric ?? benchmark.metric ?? "metric";
  const metricValue =
    typeof benchmark.primary_metric_value === "number"
      ? benchmark.primary_metric_value.toFixed(4)
      : typeof benchmark.best_loss === "number"
        ? benchmark.best_loss.toFixed(4)
        : "—";
  const featureCount =
    benchmark.feature_count ??
    (metadata.final_shape && metadata.final_shape.length === 2
      ? metadata.final_shape[1] - 1
      : undefined);
  const sampleRows = metadata.sample_rows ?? [];
  const sampleColumns = sampleRows.length > 0 ? Object.keys(sampleRows[0]) : [];
  const bestConfigEntries = Object.entries(benchmark.best_config ?? result.best_config ?? {});
  const holdoutEntries = Object.entries(benchmark.holdout ?? {});
  const leaderboard = benchmark.leaderboard ?? [];
  const generatorName = benchmark.dashboard_generator ?? "";
  const usedTemplate = generatorName.length === 0 || !generatorName.startsWith("gemini");
  const geminiModel = generatorName.startsWith("gemini:")
    ? generatorName.slice("gemini:".length)
    : generatorName;

  const openPreview = async () => {
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const preview = await startPreview(result.session_id);
      setPreviewUrl(preview.url);
    } catch (error) {
      setPreviewError(
        error instanceof Error ? error.message : "Could not start the preview.",
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const area = document.createElement("textarea");
      area.value = code;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section className="animate-fade-up space-y-5" aria-labelledby="results-heading">
      <div className="tile flex flex-wrap items-start justify-between gap-4 p-6 sm:p-8">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex size-8 items-center justify-center rounded-full bg-moss text-sheet">
              <svg viewBox="0 0 24 24" fill="none" className="size-4" aria-hidden="true">
                <path d="m5 13 4 4L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <h2 id="results-heading" className="font-display text-4xl leading-none text-ink">
              Run complete
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            The benchmark finished and the studio passed validation. Target{" "}
            <span className="font-mono text-ink">{result.target_column ?? metadata.target_column ?? "—"}</span>
            {" · "}
            <span className="font-mono text-xs">session {result.session_id.slice(0, 12)}…</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={downloadUrl(result.session_id)}
            className="primary-button"
            download={`auto_dashboard_${result.session_id}.py`}
          >
            <svg viewBox="0 0 24 24" fill="none" className="size-4" aria-hidden="true">
              <path d="M12 4v10m0 0 4-4m-4 4-4-4M4 18v1a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Download .py
          </a>
          <button type="button" onClick={onReset} className="ghost-button">
            New run
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          index="01"
          label="Task type"
          value={(result.task_type ?? "—").replace(/^\w/, (letter) => letter.toUpperCase())}
          hint="Inferred from target dtype + intent"
        />
        <Kpi
          index="02"
          label="Winning estimator"
          value={prettyEstimator(benchmark.best_estimator ?? result.winning_algorithm)}
          hint="Selected by measured FLAML loss"
        />
        <Kpi
          index="03"
          label={METRIC_LABELS[metricKey] ?? metricKey}
          value={metricValue}
          hint={
            typeof benchmark.time_budget_seconds === "number"
              ? `${benchmark.time_budget_seconds}s search budget · ${benchmark.models_tried ?? "—"} models evaluated`
              : "Holdout evaluation"
          }
        />
        <Kpi
          index="04"
          label="Final feature count"
          value={featureCount !== undefined ? String(featureCount) : "—"}
          hint={
            metadata.final_shape
              ? `${metadata.final_shape[0].toLocaleString()} rows × ${metadata.final_shape[1]} columns`
              : "After guardrails"
          }
        />
      </div>

      <div
        role="tablist"
        aria-label="Result sections"
        className="flex w-full flex-wrap gap-1 rounded-full border border-line bg-sheet p-1 shadow-soft"
      >
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            aria-selected={activeTab === tab.key}
            aria-controls={`panel-${tab.key}`}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 whitespace-nowrap rounded-full px-3 py-2.5 text-xs font-semibold transition duration-200 sm:text-sm ${
              activeTab === tab.key
                ? "bg-ink text-sheet shadow-soft"
                : "text-ink-soft hover:bg-paper hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "app" ? (
        <div
          role="tabpanel"
          id="panel-app"
          aria-labelledby="tab-app"
          className="tile p-5 sm:p-6"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink">Generated studio source</h3>
              <p className="mt-1 font-mono text-[11px] text-ink-soft">auto_dashboard.py</p>
              <p className="mt-1 truncate font-mono text-[11px] text-ink-soft">
                generated_apps/auto_dashboard_{result.session_id}.py
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={copyCode} className="ghost-button" aria-live="polite">
                {copied ? "Copied!" : "Copy code"}
              </button>
              <a
                href={downloadUrl(result.session_id)}
                className="ghost-button"
                download={`auto_dashboard_${result.session_id}.py`}
              >
                Download
              </a>
            </div>
          </div>

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openPreview}
              disabled={previewLoading}
              className="primary-button disabled:opacity-60"
            >
              {previewLoading
                ? "Starting preview..."
                : previewUrl
                  ? "Reload preview"
                  : "Preview Streamlit app"}
            </button>
            {previewUrl ? (
              <>
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ghost-button"
                >
                  Open in new tab
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewUrl(null)}
                  className="ghost-button"
                >
                  Close preview
                </button>
              </>
            ) : null}
          </div>

          {previewError ? (
            <div className="mb-4 border-l-[3px] border-danger bg-danger/[0.06] px-4 py-3 text-xs leading-relaxed text-danger">
              {previewError}
            </div>
          ) : null}

          {previewUrl ? (
            <div className="mb-4 overflow-hidden rounded-2xl border border-line bg-sheet shadow-soft">
              <iframe
                src={previewUrl}
                title="Nexus AutoML Streamlit preview"
                className="h-[44rem] w-full"
              />
            </div>
          ) : (
            <p className="mb-4 text-xs leading-relaxed text-ink-soft">
              Preview starts the generated Streamlit studio on a free local port and embeds it
              below. The preview stops when the backend stops. You can also open it in a new tab.
            </p>
          )}

          {usedTemplate ? (
            <div className="mb-4 rounded-xl border border-ochre/20 bg-ochre/[0.06] px-4 py-3 text-xs leading-relaxed text-ink">
              <span className="font-semibold">Built-in fallback template used. </span>
              {benchmark.dashboard_generator_note ??
                "Gemini did not produce a usable studio, so the built-in template was emitted."}
            </div>
          ) : (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs leading-relaxed text-ink-soft">
              <span className="chip">Studio code written by Gemini · {geminiModel}</span>
              <span>
                Passed automatic checks: valid Python, reads the dataset, calls predict, and keeps
                numeric inputs uncapped.
                {typeof benchmark.dashboard_generator_attempts === "number" &&
                benchmark.dashboard_generator_attempts > 1
                  ? ` Accepted on attempt ${benchmark.dashboard_generator_attempts}.`
                  : ""}
              </span>
            </div>
          )}

          {code ? (
            <CodeViewer code={code} />
          ) : (
            <p className="rounded-2xl border border-line bg-paper/60 px-4 py-6 text-sm text-ink-soft">
              No dashboard code was produced for this session.
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
            <span className="chip">Streamlit</span>
            <span className="chip">LabelEncoder-safe</span>
            <span className="chip">Uncapped numeric inputs</span>
            <a
              href={cleanedDataUrl(result.session_id)}
              className="underline decoration-ink/30 underline-offset-4 hover:text-ink hover:decoration-ink"
              download={`clean_${result.session_id}.csv`}
            >
              Download cleaned dataset
            </a>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-ink-soft">
            Run it with: <code className="border border-ink/20 bg-paper px-1.5 py-0.5 font-mono text-ink">streamlit run auto_dashboard_{result.session_id}.py</code>
            {" "}from the generated_apps directory.
          </p>
        </div>
      ) : null}

      {activeTab === "benchmark" ? (
        <div role="tabpanel" id="panel-benchmark" aria-labelledby="tab-benchmark" className="space-y-5">
          <div className="tile p-5 sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
              <h3 className="font-display text-3xl leading-none text-ink">Empirical search</h3>
              <span className="chip">
                {benchmark.engine ?? "flaml.AutoML"}
                {benchmark.fallback_used ? " · fallback" : ""}
              </span>
            </div>

            {benchmark.fallback_used ? (
              <div className="mb-5 rounded-xl border border-ochre/20 bg-ochre/[0.06] px-4 py-3 text-xs leading-relaxed text-ink">
                <span className="font-semibold">FLAML fallback engaged. </span>
                {benchmark.fallback_reason ?? "FLAML could not complete; a scikit-learn baseline was benchmarked instead."}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { label: "Optimised metric", value: benchmark.metric ?? "—" },
                { label: "Time budget", value: `${benchmark.time_budget_seconds ?? "—"}s` },
                { label: "Models tried", value: String(benchmark.models_tried ?? "—") },
                {
                  label: "Search validation",
                  value: benchmark.search_validation ?? "flaml auto split",
                },
                {
                  label: "Train / test rows",
                  value: `${benchmark.train_rows ?? "—"} / ${benchmark.test_rows ?? "—"}`,
                },
              ].map((item) => (
                <div key={item.label} className="tile-quiet p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-soft">
                    {item.label}
                  </p>
                  <p className="mt-1.5 font-mono text-sm text-ink">{item.value}</p>
                </div>
              ))}
            </div>

            {holdoutEntries.length > 0 ? (
              <div className="mt-5 flex flex-wrap gap-2">
                {holdoutEntries.map(([name, value]) => (
                  <span key={name} className="chip">
                    {METRIC_LABELS[name] ?? name}: <span className="font-semibold text-ink">{formatValue(value)}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="tile p-5 sm:p-6">
              <h3 className="mb-4 text-base font-semibold text-ink">Estimator leaderboard</h3>
              {leaderboard.some((row) => row.loss === null || row.loss === undefined) ? (
                <p className="mb-3 text-xs leading-relaxed text-ink-soft">
                  Candidates marked — were not reached within the time budget. Raise the budget
                  for a wider comparison.
                </p>
              ) : null}
              {leaderboard.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line font-mono text-[10px] uppercase tracking-wider text-ink-soft">
                        <th scope="col" className="pb-2 pr-3 font-semibold">Estimator</th>
                        <th scope="col" className="pb-2 pr-3 font-semibold">Best loss</th>
                        <th scope="col" className="pb-2 font-semibold">Config</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leaderboard.map((row) => (
                        <tr key={row.estimator} className="border-b border-ink/10 last:border-0">
                          <td className="py-3 pr-3">
                            <div className="font-medium text-ink">{prettyEstimator(row.estimator)}</div>
                            <div className="font-mono text-[11px] text-ink-soft">{row.estimator}</div>
                          </td>
                          <td className="py-3 pr-3 font-mono text-ink">{formatValue(row.loss)}</td>
                          <td className="max-w-[16rem] truncate py-3 font-mono text-[11px] text-ink-soft" title={JSON.stringify(row.config ?? {})}>
                            {JSON.stringify(row.config ?? {})}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-ink-soft">No per-estimator leaderboard was reported.</p>
              )}
            </div>

            <div className="tile p-5 sm:p-6">
              <h3 className="mb-4 text-base font-semibold text-ink">Winning configuration</h3>
              {bestConfigEntries.length > 0 ? (
                <dl className="divide-y divide-ink/10 font-mono text-xs">
                  {bestConfigEntries.map(([key, value]) => (
                    <div key={key} className="flex items-start justify-between gap-4 py-2.5">
                      <dt className="text-ink-soft">{key}</dt>
                      <dd className="max-w-[60%] break-words text-right text-ink">{formatValue(value)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-ink-soft">No hyperparameters were reported.</p>
              )}
            </div>
          </div>

          <div className="tile p-5 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-3xl leading-none text-ink">AI reasoning</h3>
              <span className="chip">
                {benchmark.justification_source === "gemini"
                  ? `Gemini${benchmark.justification_model ? ` (${benchmark.justification_model})` : ""} · grounded in measured results`
                  : "Deterministic fallback rationale"}
              </span>
            </div>
            <p className="whitespace-pre-line rounded-2xl border border-line bg-paper/60 px-4 py-4 text-sm leading-relaxed text-ink">
              {result.justification ?? "No justification was produced for this run."}
            </p>
            {benchmark.justification_source !== "gemini" && benchmark.justification_error ? (
              <p className="mt-3 break-words rounded-xl border border-ochre/20 bg-ochre/[0.06] px-4 py-3 font-mono text-[11px] leading-relaxed text-ink-soft">
                Gemini call failed: {benchmark.justification_error}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {activeTab === "audit" ? (
        <div role="tabpanel" id="panel-audit" aria-labelledby="tab-audit" className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="tile p-5 sm:p-6">
              <h3 className="mb-4 text-base font-semibold text-ink">Shape &amp; guardrails</h3>
              <dl className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-4 border-b border-ink/10 pb-3">
                  <dt className="text-ink-soft">Raw shape</dt>
                  <dd className="font-mono text-ink">
                    {metadata.original_shape ? metadata.original_shape.join(" × ") : "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-ink/10 pb-3">
                  <dt className="text-ink-soft">Cleaned shape</dt>
                  <dd className="font-mono text-ink">
                    {metadata.final_shape ? metadata.final_shape.join(" × ") : "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-ink/10 pb-3">
                  <dt className="text-ink-soft">Rows dropped (missing target)</dt>
                  <dd className="font-mono text-ink">{metadata.rows_dropped ?? 0}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-ink-soft">Resolved target</dt>
                  <dd className="font-mono text-ink">{result.target_column ?? metadata.target_column ?? "—"}</dd>
                </div>
              </dl>
              {metadata.missing_value_strategy ? (
                <div className="mt-4 rounded-xl border border-line bg-paper/60 p-4 text-xs leading-relaxed text-ink-soft">
                  Numeric gaps: {metadata.missing_value_strategy.numeric}. Categorical gaps:{" "}
                  {metadata.missing_value_strategy.categorical}. Rows are only dropped when the
                  target itself is missing.
                </div>
              ) : null}
            </div>

            <div className="tile p-5 sm:p-6">
              <h3 className="mb-4 text-base font-semibold text-ink">Dropped columns</h3>
              {(metadata.dropped_columns ?? []).length > 0 ? (
                <ul className="space-y-3">
                  {(metadata.dropped_columns ?? []).map((entry) => (
                    <li key={`${entry.column}-${entry.reason}`} className="rounded-xl border border-line bg-paper/55 px-3.5 py-2.5">
                      <p className="font-mono text-xs text-ink">{entry.column}</p>
                      <p className="mt-0.5 text-xs text-ink-soft">{entry.reason}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">
                  No columns were dropped — every feature passed the guardrails.
                </p>
              )}
              {(metadata.numeric_like_coerced ?? []).length > 0 ? (
                <p className="mt-4 text-xs leading-relaxed text-ink-soft">
                  Stringified numerics coerced:{" "}
                  <span className="font-mono text-ink">
                    {(metadata.numeric_like_coerced ?? []).join(", ")}
                  </span>
                </p>
              ) : null}
            </div>
          </div>

          <div className="tile p-5 sm:p-6">
            <h3 className="mb-4 text-base font-semibold text-ink">Feature inventory</h3>
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <p className="field-label">
                  Numeric ({(metadata.numeric_features ?? []).length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(metadata.numeric_features ?? []).map((feature) => (
                    <span key={feature} className="chip">
                      {feature}
                    </span>
                  ))}
                  {(metadata.numeric_features ?? []).length === 0 ? (
                    <span className="text-xs text-ink-soft">None retained</span>
                  ) : null}
                </div>
              </div>
              <div>
                <p className="field-label">
                  Categorical ({(metadata.categorical_features ?? []).length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(metadata.categorical_features ?? []).map((feature) => (
                    <span key={feature} className="chip">
                      {feature}
                    </span>
                  ))}
                  {(metadata.categorical_features ?? []).length === 0 ? (
                    <span className="text-xs text-ink-soft">None retained</span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="tile p-5 sm:p-6">
            <h3 className="mb-4 text-base font-semibold text-ink">Sample rows (cleaned)</h3>
            {sampleRows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line">
                      {sampleColumns.map((column) => (
                        <th
                          key={column}
                          scope="col"
                          className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-ink-soft"
                        >
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sampleRows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="border-b border-ink/10 last:border-0">
                        {sampleColumns.map((column) => (
                          <td key={column} className="whitespace-nowrap px-3 py-2 text-ink">
                            {formatValue(row[column])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-ink-soft">No sample rows were captured.</p>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
