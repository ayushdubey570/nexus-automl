import { useEffect, useRef, useState } from "react";
import {
  fetchResults,
  streamUrl,
  type PipelineResult,
  type StreamEvent,
} from "../api/client";

type StageKey = "data_engineering" | "flaml_benchmark" | "dashboard_generation";
type StageStatus = "pending" | "running" | "complete" | "failed";

interface StageDefinition {
  key: StageKey;
  agent: number;
  title: string;
  blurb: string;
}

const STAGES: StageDefinition[] = [
  {
    key: "data_engineering",
    agent: 1,
    title: "Data Engineering",
    blurb: "Deterministic cleaning, ID/high-missingness guardrails and profiling.",
  },
  {
    key: "flaml_benchmark",
    agent: 2,
    title: "FLAML Empirical Search",
    blurb: "Real candidates benchmarked under a strict wall-clock budget.",
  },
  {
    key: "dashboard_generation",
    agent: 3,
    title: "Dashboard Code Generation",
    blurb: "Gemini writes a standalone Streamlit prediction studio.",
  },
];

const INITIAL_STATUSES: Record<StageKey, StageStatus> = {
  data_engineering: "pending",
  flaml_benchmark: "pending",
  dashboard_generation: "pending",
};

const STATUS_LABEL: Record<StageStatus, string> = {
  pending: "Queued",
  running: "Running",
  complete: "Complete",
  failed: "Failed",
};

interface PipelineProgressProps {
  sessionId: string;
  onComplete: (result: PipelineResult) => void;
  onFailed: (message: string) => void;
}

function StatusIcon({ status, index }: { status: StageStatus; index: number }) {
  if (status === "running") {
    return (
      <span
        aria-hidden="true"
        className="flex size-9 items-center justify-center border-[1.5px] border-ink bg-accent/10"
      >
        <span className="size-4 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
      </span>
    );
  }
  if (status === "complete") {
    return (
      <span
        aria-hidden="true"
        className="flex size-9 items-center justify-center border-[1.5px] border-moss bg-moss text-sheet"
      >
        <svg viewBox="0 0 24 24" fill="none" className="size-4">
          <path d="m5 13 4 4L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span
        aria-hidden="true"
        className="flex size-9 items-center justify-center border-[1.5px] border-danger bg-danger text-sheet"
      >
        <svg viewBox="0 0 24 24" fill="none" className="size-4">
          <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-9 items-center justify-center border-[1.5px] border-ink/25 bg-paper font-mono text-xs text-ink-soft"
    >
      {index + 1}
    </span>
  );
}

export default function PipelineProgress({
  sessionId,
  onComplete,
  onFailed,
}: PipelineProgressProps) {
  const [statuses, setStatuses] = useState<Record<StageKey, StageStatus>>(INITIAL_STATUSES);
  const [progress, setProgress] = useState(4);
  const [message, setMessage] = useState("Opening the live event stream…");
  const [transport, setTransport] = useState<"stream" | "polling">("stream");
  const callbacks = useRef({ onComplete, onFailed });
  callbacks.current = { onComplete, onFailed };

  useEffect(() => {
    let disposed = false;
    let delivered = false;
    let terminal = false;
    let source: EventSource | null = null;
    let pollTimer: number | null = null;

    const markStage = (stage: string | undefined, status: StageStatus) => {
      if (!stage) return;
      setStatuses((previous) =>
        stage in previous ? { ...previous, [stage as StageKey]: status } : previous,
      );
    };

    const stopTransport = () => {
      source?.close();
      source = null;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const deliver = async () => {
      if (disposed || delivered) return;
      try {
        const payload = await fetchResults(sessionId);
        if (disposed || delivered || !payload) return;
        if (payload.status === "completed") {
          delivered = true;
          setProgress(100);
          setStatuses({
            data_engineering: "complete",
            flaml_benchmark: "complete",
            dashboard_generation: "complete",
          });
          stopTransport();
          callbacks.current.onComplete(payload);
        } else if (payload.status === "failed") {
          delivered = true;
          stopTransport();
          callbacks.current.onFailed(payload.error ?? "The pipeline failed.");
        }
      } catch {
        if (!disposed && !delivered) startPolling();
      }
    };

    function startPolling() {
      if (disposed || delivered || pollTimer !== null) return;
      setTransport("polling");
      setMessage("Live stream unavailable — polling for results instead.");
      pollTimer = window.setInterval(() => {
        if (disposed || delivered) return;
        setProgress((previous) => Math.min(previous + 2, 92));
        void deliver();
      }, 2000);
    }

    const handleEvent = (event: StreamEvent) => {
      if (disposed || delivered) return;
      switch (event.type) {
        case "session":
          if (event.message) setMessage(event.message);
          break;
        case "stage": {
          const status = event.status as StageStatus | undefined;
          if (status === "running" || status === "complete" || status === "failed") {
            markStage(event.stage, status);
          }
          if (typeof event.progress === "number") {
            setProgress((previous) => Math.max(previous, event.progress ?? previous));
          }
          if (event.message) setMessage(event.message);
          break;
        }
        case "complete":
          terminal = true;
          stopTransport();
          setProgress(100);
          if (event.message) setMessage(event.message);
          void deliver();
          break;
        case "error":
          terminal = true;
          stopTransport();
          if (!delivered) {
            delivered = true;
            callbacks.current.onFailed(event.message ?? "The pipeline failed.");
          }
          break;
        default:
          break;
      }
    };

    try {
      source = new EventSource(streamUrl(sessionId));
      source.onmessage = (raw) => {
        try {
          handleEvent(JSON.parse(raw.data) as StreamEvent);
        } catch {
          // Ignore malformed frames and keep the stream alive.
        }
      };
      source.onerror = () => {
        if (disposed || terminal || delivered) return;
        stopTransport();
        startPolling();
      };
    } catch {
      startPolling();
    }

    return () => {
      disposed = true;
      stopTransport();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const activeIndex = STAGES.findIndex((stage) => statuses[stage.key] === "running");
  const headline =
    activeIndex >= 0
      ? `Agent ${STAGES[activeIndex].agent} · ${STAGES[activeIndex].title}`
      : progress >= 100
        ? "Pipeline complete"
        : "Preparing the pipeline";

  return (
    <section className="tile animate-fade-up p-6 sm:p-8" aria-labelledby="pipeline-heading">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-ink/15 pb-5">
        <div>
          <h2 id="pipeline-heading" className="font-display text-3xl leading-none text-ink">
            {headline}
          </h2>
          <p className="mt-2 font-mono text-[11px] text-ink-soft">
            session {sessionId.slice(0, 12)}…
          </p>
        </div>
        <span className="chip">
          <span
            aria-hidden="true"
            className={`size-1.5 ${
              transport === "stream" ? "bg-moss" : "bg-ochre"
            }`}
          />
          {transport === "stream" ? "Live SSE stream" : "Polling fallback"}
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        aria-label="Pipeline progress"
        className="mb-3 h-2.5 w-full overflow-hidden border-[1.5px] border-ink bg-paper"
      >
        <div
          className="h-full bg-accent transition-[width] duration-500 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>
      <div className="mb-7 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-ink-soft">
        <span>{progress}%</span>
        <span className="normal-case tracking-normal">CPU-only search</span>
      </div>

      <ol className="space-y-3">
        {STAGES.map((stage, index) => {
          const status = statuses[stage.key];
          return (
            <li
              key={stage.key}
              className={`flex items-start gap-4 border px-4 py-4 transition ${
                status === "running"
                  ? "border-ink bg-accent-soft/50"
                  : status === "complete"
                    ? "border-moss/40 bg-moss/[0.05]"
                    : status === "failed"
                      ? "border-danger/50 bg-danger/[0.05]"
                      : "border-ink/15 bg-paper/50"
              }`}
            >
              <StatusIcon status={status} index={index} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-ink">{stage.title}</h3>
                  <span className="border border-ink/30 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-soft">
                    Agent {stage.agent}
                  </span>
                  <span
                    className={`ml-auto font-mono text-[11px] font-medium ${
                      status === "complete"
                        ? "text-moss"
                        : status === "failed"
                          ? "text-danger"
                          : status === "running"
                            ? "text-accent"
                            : "text-ink-soft/70"
                    }`}
                  >
                    {STATUS_LABEL[status]}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-soft">{stage.blurb}</p>
              </div>
            </li>
          );
        })}
      </ol>

      <div aria-live="polite" role="status" className="mt-6 border-l-[3px] border-ink bg-paper px-4 py-3">
        <p className="text-xs leading-relaxed text-ink">{message}</p>
      </div>

      <p className="mt-4 text-[11px] leading-relaxed text-ink-soft">
        FLAML benchmarks real estimators within the budget you selected. Keep this tab open;
        results appear automatically when the final agent finishes.
      </p>
    </section>
  );
}
