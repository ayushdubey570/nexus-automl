/// <reference types="vite/client" />

const RAW_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";
const API_BASE = RAW_BASE.replace(/\/$/, "");

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface StartPipelineArgs {
  file: File;
  intent: string;
  targetColumn?: string;
  timeBudget: number;
}

export interface StartPipelineResponse {
  session_id: string;
  status: string;
}

export interface DroppedColumn {
  column: string;
  reason: string;
}

export interface ColumnProfile {
  name: string;
  dtype: string;
  role: "numeric" | "categorical" | string;
  missing_pct: number;
  unique: number;
  is_target: boolean;
}

export interface DataMetadata {
  original_shape?: number[];
  final_shape?: number[];
  rows_dropped?: number;
  dropped_columns?: DroppedColumn[];
  numeric_features?: string[];
  categorical_features?: string[];
  columns?: ColumnProfile[];
  target_column?: string;
  numeric_like_coerced?: string[];
  sample_rows?: Array<Record<string, unknown>>;
  missing_value_strategy?: Record<string, string>;
  guardrails?: Record<string, number>;
}

export interface LeaderboardRow {
  estimator: string;
  loss: number | null;
  metric?: string;
  config?: Record<string, unknown>;
}

export interface FeatureSchemaItem {
  name: string;
  kind: string;
  dtype: string;
  unique: number;
  categories: string[];
}

export interface BenchmarkSummary {
  engine?: string;
  task?: string;
  metric?: string;
  primary_metric?: string;
  primary_metric_value?: number;
  time_budget_seconds?: number;
  estimators_considered?: string[];
  models_tried?: number;
  best_estimator?: string;
  best_loss?: number | null;
  best_config?: Record<string, unknown>;
  leaderboard?: LeaderboardRow[];
  holdout?: Record<string, number>;
  feature_count?: number;
  train_rows?: number;
  test_rows?: number;
  feature_schema?: FeatureSchemaItem[];
  target_classes?: string[];
  search_seconds?: number;
  fallback_used?: boolean;
  fallback_reason?: string;
  dashboard_generator?: string;
  dashboard_generator_note?: string;
  dashboard_generator_attempts?: number;
  search_validation?: string;
  justification_source?: string;
  justification_model?: string | null;
  justification_error?: string;
  estimators_not_evaluated?: string[];
}

export interface PipelineResult {
  session_id: string;
  status: "queued" | "running" | "completed" | "failed" | string;
  current_stage?: string;
  error?: string | null;
  target_column?: string;
  time_budget?: number;
  data_metadata?: DataMetadata;
  task_type?: string;
  winning_algorithm?: string;
  best_config?: Record<string, unknown>;
  benchmark_summary?: BenchmarkSummary;
  justification?: string;
  dashboard_code?: string | null;
  generated_script_path?: string | null;
  cleaned_file_path?: string | null;
}

export interface StreamEvent {
  type: "session" | "stage" | "complete" | "error" | string;
  session_id?: string;
  agent?: number;
  stage?: string;
  status?: "pending" | "running" | "complete" | "failed" | string;
  message?: string;
  progress?: number;
  detail?: Record<string, unknown>;
  summary?: Record<string, unknown>;
}

export async function startPipeline(
  args: StartPipelineArgs,
): Promise<StartPipelineResponse> {
  const form = new FormData();
  form.append("file", args.file);
  form.append("intent", args.intent);
  form.append("time_budget", String(args.timeBudget));
  if (args.targetColumn && args.targetColumn.trim()) {
    form.append("target_column", args.targetColumn.trim());
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/pipeline/start`, {
      method: "POST",
      body: form,
    });
  } catch {
    throw new ApiError(
      "Could not reach the Nexus API. Is the FastAPI backend running on port 8000?",
      0,
    );
  }

  if (!response.ok) {
    throw new ApiError(await extractError(response), response.status);
  }

  return (await response.json()) as StartPipelineResponse;
}

export async function fetchResults(
  sessionId: string,
): Promise<PipelineResult | null> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/pipeline/results/${sessionId}`, {
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Lost connection to the Nexus API.", 0);
  }

  if (response.status === 202) {
    return null;
  }
  if (!response.ok) {
    throw new ApiError(await extractError(response), response.status);
  }
  return (await response.json()) as PipelineResult;
}

export function streamUrl(sessionId: string): string {
  return `${API_BASE}/api/pipeline/stream/${encodeURIComponent(sessionId)}`;
}

export function downloadUrl(sessionId: string): string {
  return `${API_BASE}/api/pipeline/download/${encodeURIComponent(sessionId)}`;
}

export function cleanedDataUrl(sessionId: string): string {
  return `${API_BASE}/api/pipeline/artifacts/${encodeURIComponent(sessionId)}/cleaned`;
}

export interface PreviewResponse {
  session_id: string;
  url: string;
  port: number;
  reused?: boolean;
}

export async function startPreview(sessionId: string): Promise<PreviewResponse> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/api/pipeline/preview/${encodeURIComponent(sessionId)}`,
      { method: "POST" },
    );
  } catch {
    throw new ApiError("Could not reach the Nexus API to start the preview.", 0);
  }

  if (!response.ok) {
    throw new ApiError(await extractError(response), response.status);
  }
  return (await response.json()) as PreviewResponse;
}

async function extractError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "detail" in body) {
      const detail = (body as { detail: unknown }).detail;
      if (typeof detail === "string") {
        return detail;
      }
      return JSON.stringify(detail);
    }
  } catch {
    // fall through to the status message
  }
  return `Request failed with status ${response.status}`;
}
