# Nexus AutoML

**An LLM-Driven Multi-Agent Architecture for Dynamic Predictive Modeling and Pipeline Generation**

Nexus AutoML turns a raw CSV plus a business objective into an empirically benchmarked model
and a downloadable, standalone Streamlit prediction studio. It is a decoupled full-stack
application: a **FastAPI + LangGraph + FLAML** backend and a **React + TypeScript + Vite +
Tailwind** frontend, designed to run on a standard CPU-only Linux machine.

The key architectural claim of this thesis build: **algorithm selection is empirical, not
guessed.** The LLM never picks the model from dataset dimensions or a prompt alone. FLAML
benchmarks real candidate estimators under a strict wall-clock budget, and the LLM is used
only to (a) explain the measured benchmark and (b) generate the deployment artifact.

---

## 1. Architecture

```text
 ┌──────────────┐   multipart    ┌──────────────────────────────────────────────┐
 │  React SPA   │ ─────────────▶ │  FastAPI  (backend/main.py)                  │
 │  Vite :5173  │ ◀───────────── │  /api/pipeline/start · stream · results      │
 └──────────────┘   SSE events   └───────────────────────┬──────────────────────┘
                                                         │ LangGraph StateGraph
                                                         ▼
                        ┌────────────────────────────────────────────────────┐
                        │ NexusState (TypedDict) shared pipeline state       │
                        └───────┬──────────────────┬───────────────┬─────────┘
                                ▼                  ▼               ▼
                     ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────┐
                     │ Agent 1          │ │ Agent 2          │ │ Agent 3          │
                     │ Data Engineering │ │ FLAML Empirical  │ │ Dashboard Codegen│
                     │ (deterministic)  │ │ Search + Gemini  │ │ Gemini + fallback│
                     └──────────────────┘ └──────────────────┘ └──────────────────┘
                                │                  │               │
                        clean_data/*.csv   benchmark + config   generated_apps/*.py
```

| Agent | Module | Responsibility |
| --- | --- | --- |
| 1 | `backend/agents/data_engineer.py` | Whitespace stripping, numeric-like coercion (`" 42.5 "`, `"$1,200"`, `"12%"`), >60% missingness guardrail, identifier/high-cardinality text guardrail, median/mode imputation, profiling report. |
| 2 | `backend/agents/flaml_benchmark.py` | Target resolution, task inference, stratified split, `flaml.AutoML().fit(...)` with a strict `time_budget` and an adaptive installed-estimator list (core families plus extra families such as `xgb_limitdepth`, `catboost`, `lrl2`, `kneighbor` or `sgd` when budget and data allow; 5-fold CV model selection when the training split is large enough), holdout evaluation, leaderboard extraction (including candidates not reached in the budget), Gemini rationale, scikit-learn fallback. |
| 3 | `backend/agents/dashboard_coder.py` | Gemini-generated `auto_dashboard.py` (fences stripped, auto-repaired, AST-validated, up to 3 attempts with validator feedback), built-in template fallback, safe `LabelEncoder` handling, uncapped numeric inputs, matplotlib/seaborn diagnostics. |

The graph executes `data_engineering → flaml_benchmark → dashboard_generation`, with
conditional edges that terminate immediately when a node records an error.

### Design guarantees

- **No GPU required.** FLAML's time-budgeted search and LightGBM/XGBoost CPU wheels keep
  interactive runs fast (default `30s`).
- **LLM outages never break the pipeline.** Missing `GOOGLE_API_KEY`, API errors or invalid
  generated code all fall back to deterministic, tested output.
- **The generated app is validated.** Gemini output is stripped of markdown fences, repaired
  (capped input keywords are removed), parsed with `ast.parse`, and required to import
  Streamlit, read the dataset, call `predict` and embed the target column. If checks still
  fail, the problems go back to Gemini for a corrected full file (up to 3 attempts); the
  built-in template is used only when every attempt fails.
- **Reproducibility.** Fixed `random_state=42`, a persisted cleaned dataset, a persisted results
  JSON per session, and every dropped column recorded with a reason.

---

## 2. Repository layout

```text
nexus-automl/
├── README.md
├── backend/
│   ├── requirements.txt
│   ├── .env.example
│   ├── main.py                  # FastAPI + SSE + LangGraph wiring
│   ├── core/
│   │   ├── config.py            # pydantic-settings configuration
│   │   └── state.py             # NexusState TypedDict
│   ├── agents/
│   │   ├── data_engineer.py     # Agent 1
│   │   ├── flaml_benchmark.py   # Agent 2
│   │   └── dashboard_coder.py   # Agent 3 + Gemini helpers
│   ├── utils/file_handlers.py
│   └── workspace/               # runtime artifacts (git-ignored content)
│       ├── raw_data/
│       ├── clean_data/
│       ├── generated_apps/
│       ├── results/
│       └── logs/
└── frontend/
    ├── package.json
    ├── index.html
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── index.css
        ├── api/client.ts
        └── components/
            ├── UploadForm.tsx
            ├── PipelineProgress.tsx
            └── ResultsDashboard.tsx
```

`workspace/results/` and `workspace/logs/` are created automatically at startup; the three
`.gitkeep` folders ship with the repository.

---

## 3. Prerequisites

- **Python 3.10 – 3.12** (3.12 recommended). Do **not** use Python 3.13: the pinned `numpy==1.26.4` and `pyarrow==17.0.0` have no Python 3.13 wheels, so pip tries to build them from source and fails.
- **Node.js 18+** and npm 9+
- A Gemini API key from <https://aistudio.google.com/apikey> (optional — the deterministic
  fallbacks keep the full pipeline functional without it)
- No GPU, no CUDA, no Docker

---

## 4. Backend setup

```bash
cd nexus-automl/backend

# 1. Virtual environment (must be Python 3.12; check with `python3.12 --version`)
python3.12 -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate

# 2. Dependencies
python -m pip install --upgrade pip
pip install -r requirements.txt

# 3. Configuration
cp .env.example .env
# open .env and set GOOGLE_API_KEY=...   (optional but recommended)

# 4. Run the API (from the backend/ directory so module imports resolve)
uvicorn main:app --reload --port 8000
```

Sanity checks:

- <http://localhost:8000/api/health> → `{"status":"ok", ...}`
- <http://localhost:8000/docs> → interactive OpenAPI docs

### Environment variables (`backend/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `GOOGLE_API_KEY` | *(empty)* | Enables Gemini justifications + dashboard codegen |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model for dashboard generation |
| `GEMINI_REASONING_MODEL` | `gemini-2.5-pro` | Model for the statistical justification |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed origins |
| `FLAML_TIME_BUDGET` | `30` | Default search budget (seconds) |

> The slider and API clamp use a fixed 5–120s window set in code. Old
> `FLAML_MIN_TIME_BUDGET` / `FLAML_MAX_TIME_BUDGET` keys in your `.env` are ignored.
| `MAX_UPLOAD_MB` | `50` | Upload limit |
| `TEST_SIZE` / `RANDOM_STATE` | `0.25` / `42` | Holdout split |
| `WORKSPACE_DIR` | `backend/workspace` | Artifact root |

---

## 5. Frontend setup

```bash
cd nexus-automl/frontend
npm install
npm run dev
```

Open <http://localhost:5173>. Vite proxies `/api` to `http://127.0.0.1:8000`, so no CORS
configuration is needed in development. For a non-default API host:

```bash
VITE_API_PROXY_TARGET=http://127.0.0.1:8000 npm run dev
```

Production build check:

```bash
npm run build      # tsc --noEmit && vite build
```

> If you serve the frontend from a non-localhost hostname, add it explicitly with
> `VITE_ALLOWED_HOSTS=myhost.example` (never allow all hosts).

---

## 6. End-to-end smoke test

### 6.1 Create a sample churn CSV

```bash
cd nexus-automl
python3 - <<'PY'
import numpy as np, pandas as pd

rng = np.random.default_rng(7)
n = 600
df = pd.DataFrame({
    "CustomerID": [f"C{1000 + i}" for i in range(n)],
    "Gender": rng.choice(["Female", "Male"], n),
    "SeniorCitizen": rng.integers(0, 2, n),
    "Tenure": rng.integers(0, 72, n),
    "MonthlyCharges": np.round(rng.uniform(18, 120, n), 2),
    "TotalCharges": np.round(rng.uniform(100, 8000, n), 2).astype(str),
    "Contract": rng.choice(["Month-to-month", "One year", "Two year"], n),
    "PaperlessBilling": rng.choice(["Yes", "No"], n),
    "Churn": rng.choice(["Yes", "No"], n, p=[0.27, 0.73]),
})
# Stringified numeric anomaly + genuine missing values
df.loc[::7, "TotalCharges"] = df.loc[::7, "TotalCharges"].map(lambda v: f" {v} ")
df.loc[df.sample(frac=0.02, random_state=1).index, "MonthlyCharges"] = np.nan
df["Notes"] = np.where(rng.random(n) < 0.7, np.nan, "free text note")
df.to_csv("sample_churn.csv", index=False)
print("wrote sample_churn.csv", df.shape)
PY
```

### 6.2 UI checklist

1. Start backend (`uvicorn main:app --reload`) and frontend (`npm run dev`).
2. Upload `sample_churn.csv`.
3. Intent: *"Predict which telecom customers will churn so retention can prioritise outreach."*
4. Leave **Target column** empty (it should resolve to `Churn`) and keep the default 30s budget.
5. Launch the pipeline and watch the three agent stages stream over SSE.
6. Verify the KPI cards: Task type = `Classification`, winning estimator from FLAML
   (`lgbm` / `rf` / `extra_tree` / `xgboost`), holdout accuracy, feature count.
7. Open **FLAML Benchmark & AI Reasoning** → leaderboard, winning config, holdout metrics,
   grounded justification (Gemini or deterministic fallback).
8. Open **Data Engineering Audit** → `CustomerID` dropped as identifier-like, `Notes` dropped
   for >60% missingness, `TotalCharges` coerced to numeric, `MonthlyCharges` median-imputed.
9. Click **Download .py**, then run the generated studio:

   ```bash
   cd nexus-automl/backend/workspace/generated_apps
   streamlit run auto_dashboard_<session_id>.py
   ```

10. In the studio, enter a value far outside the training range for `Tenure` or
    `MonthlyCharges` — inputs must accept it (no `min_value`/`max_value` caps) — and confirm
    predictions, confidence and the diagnostic chart render.
11. Press **New run** and repeat with a regression target (e.g. rename `TotalCharges` to a
    continuous label) to confirm task inference and the predicted-vs-actual chart.

### 6.3 API-only smoke test

```bash
curl -s http://localhost:8000/api/health

SESSION=$(curl -s -X POST http://localhost:8000/api/pipeline/start \
  -F "file=@sample_churn.csv" \
  -F "intent=Predict customer churn to prioritise retention outreach" \
  -F "time_budget=10" | python3 -c "import sys,json;print(json.load(sys.stdin)['session_id'])")

echo "session: $SESSION"

# Live SSE stream (Ctrl+C when the complete event arrives)
curl -N http://localhost:8000/api/pipeline/stream/$SESSION

# Structured result
curl -s http://localhost:8000/api/pipeline/results/$SESSION | python3 -m json.tool | head -60

# Generated Streamlit app
curl -OJ http://localhost:8000/api/pipeline/download/$SESSION
```

Expected in `results`:

```json
{
  "status": "completed",
  "task_type": "classification",
  "winning_algorithm": "lgbm",
  "best_config": { "...": "..." },
  "benchmark_summary": {
    "engine": "flaml.AutoML",
    "primary_metric": "accuracy",
    "leaderboard": [{ "estimator": "lgbm", "loss": 0.79 }],
    "holdout": { "accuracy": 0.78, "f1_weighted": 0.77 },
    "fallback_used": false
  },
  "justification": "...",
  "dashboard_code": "\"\"\"Standalone Streamlit ..."
}
```

---

## 7. API reference

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/pipeline/start` | Multipart: `file`, `intent`, optional `target_column`, optional `time_budget`. Returns `202 {"session_id": ...}`. |
| `GET` | `/api/pipeline/stream/{session_id}` | `text/event-stream` of `session`, `stage`, `complete`, `error` events. Replays the event log on reconnect and sends keep-alive comments. |
| `GET` | `/api/pipeline/results/{session_id}` | Full result JSON. Returns `202` while still running. |
| `GET` | `/api/pipeline/download/{session_id}` | `auto_dashboard_<id>.py` attachment. |
| `POST` | `/api/pipeline/preview/{session_id}` | Starts the generated Streamlit studio on a free localhost port and returns `{"url": ...}` for the in-app preview. |
| `GET` | `/api/pipeline/artifacts/{id}/cleaned` | Cleaned CSV download. |
| `GET` | `/api/health` | Service + LLM configuration status. |

SSE event shapes:

```json
{"type":"stage","agent":2,"stage":"flaml_benchmark","status":"complete",
 "message":"flaml.AutoML selected 'lgbm' ...","progress":75,
 "detail":{"task_type":"classification","holdout":{"accuracy":0.78}}}
{"type":"complete","progress":100,"message":"Pipeline complete...",
 "summary":{"winning_algorithm":"lgbm","primary_metric":"accuracy"}}
{"type":"error","progress":100,"message":"ValueError: ..."}
```

---

## 8. Failure & fallback behaviour

| Failure | Behaviour |
| --- | --- |
| No `GOOGLE_API_KEY` | Justification becomes a deterministic summary of the measured numbers; dashboard uses the built-in fallback template. |
| One Gemini model fails (404 / 429 / timeout) | `generate_text_detailed` retries with the configured fast model, then `gemini-2.5-flash` and `gemini-2.0-flash`. If all fail, the deterministic summary runs and `justification_error` records the API errors. |
| Gemini returns malformed code | The validator repairs safe issues and sends exact problems plus the draft back to Gemini (up to 3 attempts). Only if every attempt fails is the built-in template emitted (`benchmark_summary.dashboard_generator_note` gives the reason). |
| FLAML raises (unsupported dtype / too-tight budget) | `RandomForestClassifier`/`Regressor` baseline is trained on the same split; `benchmark_summary.fallback_used = true` with `fallback_reason`. |
| Target requested but missing | HTTP pipeline error naming the available columns. |
| Single-class target, <25 usable rows, empty CSV | Explicit pipeline error, surfaced through the SSE `error` event. |
| SSE unsupported/proxied away | Frontend automatically falls back to polling `/api/pipeline/results/{id}` every 2s. |

---

## 9. Notes for the thesis write-up

- **Why FLAML over static selection:** the search is budget-aware and evaluates real learners,
  so the reported `best_loss`, config and leaderboard are measured evidence rather than an LLM
  assertion. The LLM's role is bounded to explanation and artifact generation.
- **Why deterministic Agent 1:** cleaning decisions must be auditable; every dropped column is
  reported with a numeric reason (missingness percentage or uniqueness ratio).
- **Why a fallback:** a thesis demo must not fail in front of an examiner due to a flaky API
  call, so both LLM stages have deterministic equivalents.
- **Honest limitations:** a 5–120s budget (30s default) still searches only part of the
  hyperparameter space, reported metrics come from a single 75/25 holdout split (no nested CV;
  model selection uses 5-fold CV inside the training split when data allows), and dashboard
  codegen is validated syntactically but not executed automatically.

---

## 10. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `ModuleNotFoundError: core` | Run `uvicorn main:app --reload` **from `backend/`**, not the repo root. |
| `lightgbm` import error | `pip install lightgbm==4.5.0`; the pipeline still works with `rf`/`extra_tree`. |
| FLAML reports fallback | Check `benchmark_summary.fallback_reason`; usually a dtype edge case or a budget below 5s. |
| `npm run dev` host blocked | Add the hostname to `VITE_ALLOWED_HOSTS` (comma-separated). |
| `pyarrow` build error / `No module named 'pkg_resources'` during pip install | Your venv uses Python 3.13. Delete `.venv` and recreate it with Python 3.12 (`rm -rf .venv && python3.12 -m venv .venv`). |
| Gemini 403/404, or the UI says Gemini unavailable | Verify the key, model name and that the Generative Language API is enabled. The app retries with `gemini-2.5-flash` / `gemini-2.0-flash`; the exact API error is shown under AI reasoning (`benchmark_summary.justification_error`). |
| `streamlit run` can't find data | Run it from `backend/workspace/generated_apps/`; the script resolves `../clean_data/`. |
| Port already in use | `uvicorn main:app --reload --port 8001` and `VITE_API_PROXY_TARGET=http://127.0.0.1:8001 npm run dev`. |

---

## 11. Tech stack

Backend: FastAPI, Uvicorn, LangGraph, LangChain Google GenAI, FLAML, scikit-learn, LightGBM,
XGBoost, pandas, NumPy, matplotlib, seaborn, pydantic-settings.
Frontend: React 18, TypeScript, Vite 6, Tailwind CSS 4.
Generated artifact: Streamlit + scikit-learn + seaborn.
