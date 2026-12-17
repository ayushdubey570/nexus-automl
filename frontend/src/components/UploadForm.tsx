import {
  useId,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MIN_TIME_BUDGET = 5;
const MAX_TIME_BUDGET = 120;
const DEFAULT_TIME_BUDGET = 30;

export interface UploadSubmission {
  file: File;
  intent: string;
  targetColumn: string;
  timeBudget: number;
}

interface UploadFormProps {
  busy: boolean;
  error: string | null;
  onSubmit: (submission: UploadSubmission) => Promise<void> | void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function UploadForm({ busy, error, onSubmit }: UploadFormProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [intent, setIntent] = useState("");
  const [target, setTarget] = useState("");
  const [budget, setBudget] = useState(DEFAULT_TIME_BUDGET);
  const [dragging, setDragging] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);

  const fileInputId = useId();
  const intentId = useId();
  const targetId = useId();
  const budgetId = useId();
  const validationId = useId();

  const acceptFile = (candidate: File | null | undefined) => {
    if (!candidate) return;
    if (!candidate.name.toLowerCase().endsWith(".csv")) {
      setValidation(`"${candidate.name}" is not a CSV file. Export your dataset as .csv first.`);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (candidate.size === 0) {
      setValidation("That CSV is empty. Pick a file with a header row and at least a few records.");
      setFile(null);
      return;
    }
    if (candidate.size > MAX_FILE_BYTES) {
      setValidation(
        `"${candidate.name}" is ${formatBytes(candidate.size)}. The upload limit is 50 MB.`,
      );
      setFile(null);
      return;
    }
    setValidation(null);
    setFile(candidate);
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    acceptFile(event.dataTransfer.files?.[0]);
  };

  const clearFile = () => {
    setFile(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) {
      setValidation("Attach a CSV dataset to begin.");
      return;
    }
    if (intent.trim().length < 4) {
      setValidation("Describe the business objective (at least 4 characters).");
      return;
    }
    setValidation(null);
    try {
      await onSubmit({
        file,
        intent: intent.trim(),
        targetColumn: target.trim(),
        timeBudget: budget,
      });
    } catch (caught) {
      setValidation(caught instanceof Error ? caught.message : "Could not start the pipeline.");
    }
  };

  const describedBy = validation ? validationId : undefined;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="tile animate-fade-up p-6 sm:p-8"
      aria-busy={busy}
    >
      <div className="mb-7 flex items-start justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="eyebrow text-accent">Step 1 / 3</p>
          <h2 className="mt-2 font-display text-4xl leading-none text-ink">
            Start a new pipeline run
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
            Upload a CSV, describe the objective, and let the agents benchmark real candidate
            models before you decide.
          </p>
        </div>
        <span className="hidden shrink-0 rounded-full bg-accent-soft px-3 py-1 font-mono text-[11px] font-semibold text-accent-deep sm:inline-flex">
          CSV in · studio out
        </span>
      </div>

      <div className="mb-6">
        <span className="field-label" id={`${fileInputId}-label`}>
          Dataset (CSV)
        </span>
        <div
          className={`rounded-2xl border border-dashed transition duration-300 ${
            dragging
              ? "border-accent bg-accent-soft/70"
              : file
                ? "border-moss/50 bg-moss/[0.05]"
                : "border-ink/20 bg-paper/55 hover:border-ink/35 hover:bg-paper/80"
          }`}
        >
          <input
            ref={inputRef}
            id={fileInputId}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(event) => acceptFile(event.target.files?.[0])}
            aria-labelledby={`${fileInputId}-label`}
            aria-describedby={describedBy}
            disabled={busy}
          />
          <label
            htmlFor={fileInputId}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className="flex cursor-pointer flex-col items-center justify-center gap-3 px-6 py-10 text-center focus-within:ring-2 focus-within:ring-ink focus-within:ring-offset-2 focus-within:ring-offset-sheet"
          >
            <span
              aria-hidden="true"
              className="flex size-12 items-center justify-center rounded-2xl border border-line bg-sheet text-accent shadow-soft transition-transform duration-300 group-hover:-translate-y-0.5"
            >
              <svg viewBox="0 0 24 24" fill="none" className="size-5" aria-hidden="true">
                <path
                  d="M12 16V4m0 0 4 4m-4-4-4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            {file ? (
              <span className="text-sm">
                <span className="font-semibold text-ink">{file.name}</span>
                <span className="ml-2 font-mono text-xs text-ink-soft">{formatBytes(file.size)}</span>
              </span>
            ) : (
              <>
                <span className="text-sm font-medium text-ink">
                  Drag &amp; drop your CSV here
                </span>
                <span className="font-mono text-[11px] text-ink-soft">
                  or press Enter to browse · up to 50 MB
                </span>
              </>
            )}
          </label>
        </div>
        {file ? (
          <button type="button" onClick={clearFile} className="mt-2 rounded-full px-1 font-mono text-[11px] text-ink-soft underline-offset-4 transition-colors hover:text-ink hover:underline">
            Remove selected file
          </button>
        ) : null}
      </div>

      <div className="mb-5">
        <label htmlFor={intentId} className="field-label">
          Business intent <span className="text-accent">*</span>
        </label>
        <textarea
          id={intentId}
          value={intent}
          onChange={(event) => setIntent(event.target.value)}
          rows={3}
          required
          disabled={busy}
          placeholder="e.g. Predict which telecom customers will churn next quarter so retention can prioritize outreach."
          className="text-input resize-y"
          aria-describedby={describedBy}
        />
        <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">
          The intent guides target resolution, task-type inference and the written rationale.
        </p>
      </div>

      <div className="mb-6 grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={targetId} className="field-label">
            Target column <span className="text-ink-soft/70">(optional)</span>
          </label>
          <input
            id={targetId}
            type="text"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            disabled={busy}
            placeholder="e.g. Churn"
            className="text-input"
            autoComplete="off"
            spellCheck={false}
          />
          <p className="mt-1.5 text-xs text-ink-soft">Leave empty to infer it automatically.</p>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <label htmlFor={budgetId} className="field-label mb-0">
              FLAML time budget
            </label>
            <output htmlFor={budgetId} className="rounded-full border border-line bg-paper px-2.5 py-0.5 font-mono text-xs font-medium text-accent-deep">
              {budget}s
            </output>
          </div>
          <input
            id={budgetId}
            type="range"
            min={MIN_TIME_BUDGET}
            max={MAX_TIME_BUDGET}
            step={1}
            value={budget}
            onChange={(event) => setBudget(Number(event.target.value))}
            disabled={busy}
            className="mt-3 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-ink/10 accent-accent"
            aria-valuemin={MIN_TIME_BUDGET}
            aria-valuemax={MAX_TIME_BUDGET}
            aria-valuenow={budget}
            aria-valuetext={`${budget} seconds`}
          />
          <div className="mt-1 flex justify-between font-mono text-[11px] text-ink-soft">
            <span>5s</span>
            <span>120s</span>
          </div>
        </div>
      </div>

      <div aria-live="polite" className="min-h-0">
        {validation ? (
          <p id={validationId} role="alert" className="mb-4 rounded-xl border border-danger/20 bg-danger/[0.06] px-4 py-3 text-sm text-danger">
            {validation}
          </p>
        ) : null}
        {!validation && error ? (
          <p role="alert" className="mb-4 rounded-xl border border-danger/20 bg-danger/[0.06] px-4 py-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>

      <button type="submit" disabled={busy} className="primary-button w-full sm:w-auto">
        {busy ? (
          <>
            <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-sheet/40 border-t-sheet" />
            Starting pipeline…
          </>
        ) : (
          <>
            Launch agent pipeline
            <svg viewBox="0 0 24 24" fill="none" className="size-4" aria-hidden="true">
              <path d="M5 12h14m0 0-5-5m5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </>
        )}
      </button>
    </form>
  );
}
