"""Nexus AutoML FastAPI entrypoint.

Exposes the LangGraph pipeline as an SSE-streamed HTTP API:

    POST /api/pipeline/start               -> {"session_id": ...}
    GET  /api/pipeline/stream/{session_id} -> text/event-stream of stage events
    GET  /api/pipeline/results/{session_id}-> structured JSON result
    GET  /api/pipeline/download/{session_id} -> auto_dashboard.py attachment
"""

from __future__ import annotations

import asyncio
import json
import socket
import subprocess
import sys
import time
import uuid
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from langgraph.graph import END, StateGraph

from agents import (
    run_dashboard_generation,
    run_data_engineering,
    run_flaml_benchmark,
)
from core.config import settings
from core.state import NexusState
from utils.file_handlers import (
    clean_data_path,
    ensure_directories,
    generated_app_path,
    raw_data_path,
    read_json,
    results_path,
    save_upload,
    sanitize_for_json,
    write_json,
)

MAX_UPLOAD_BYTES = settings.max_upload_mb * 1024 * 1024


# ---------------------------------------------------------------------------
# Session & event plumbing
# ---------------------------------------------------------------------------
@dataclass
class PipelineSession:
    session_id: str
    status: str = "queued"
    events: List[Dict[str, Any]] = field(default_factory=list)
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
    loop: Optional[asyncio.AbstractEventLoop] = None
    wakeup: Optional[asyncio.Queue] = None
    task: Optional[asyncio.Task] = None


SESSIONS: Dict[str, PipelineSession] = {}

# Running Streamlit preview processes, keyed by session id.
PREVIEWS: Dict[str, Dict[str, Any]] = {}


def _free_port() -> int:
    """Ask the OS for a free localhost port."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return int(probe.getsockname()[1])


def stop_all_previews() -> None:
    """Terminate every preview server started by this backend process."""
    for entry in list(PREVIEWS.values()):
        process = entry.get("process")
        if process is not None and process.poll() is None:
            try:
                process.terminate()
            except OSError:
                pass
    PREVIEWS.clear()


def _start_preview(session_id: str, script: Path) -> Dict[str, Any]:
    """Start (or reuse) a Streamlit server for one generated dashboard."""
    existing = PREVIEWS.get(session_id)
    if existing and existing["process"].poll() is None:
        return {
            "session_id": session_id,
            "url": existing["url"],
            "port": existing["port"],
            "reused": True,
        }

    port = _free_port()
    command = [
        sys.executable,
        "-m",
        "streamlit",
        "run",
        str(script),
        "--server.port",
        str(port),
        "--server.address",
        "127.0.0.1",
        "--server.headless",
        "true",
        "--server.fileWatcherType",
        "none",
        "--browser.gatherUsageStats",
        "false",
    ]
    process = subprocess.Popen(
        command,
        cwd=str(script.parent),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    deadline = time.time() + 30.0
    ready = False
    while time.time() < deadline:
        if process.poll() is not None:
            break
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                ready = True
                break
        except OSError:
            time.sleep(0.4)

    if not ready:
        if process.poll() is None:
            process.terminate()
        raise HTTPException(
            status_code=500,
            detail=(
                "The Streamlit preview did not start in time. "
                "Run `streamlit run` on the generated file to see the error."
            ),
        )

    url = f"http://127.0.0.1:{port}"
    PREVIEWS[session_id] = {"process": process, "port": port, "url": url}
    return {
        "session_id": session_id,
        "url": url,
        "port": port,
        "reused": False,
    }


def _record_event(session: PipelineSession, payload: Dict[str, Any]) -> None:
    session.events.append(payload)
    if session.wakeup is not None:
        session.wakeup.put_nowait(None)


def emit(session_id: str, payload: Dict[str, Any]) -> None:
    """Thread-safe event emission into a session's replayable log."""
    session = SESSIONS.get(session_id)
    if session is None:
        return
    safe_payload = sanitize_for_json(payload)
    if session.loop is not None:
        session.loop.call_soon_threadsafe(_record_event, session, safe_payload)
    else:
        _record_event(session, safe_payload)


def stage_event(
    session_id: str,
    agent: int,
    stage: str,
    status: str,
    message: str,
    progress: int,
    detail: Optional[Dict[str, Any]] = None,
) -> None:
    payload: Dict[str, Any] = {
        "type": "stage",
        "agent": agent,
        "stage": stage,
        "status": status,
        "message": message,
        "progress": progress,
    }
    if detail:
        payload["detail"] = detail
    emit(session_id, payload)


# ---------------------------------------------------------------------------
# LangGraph nodes
# ---------------------------------------------------------------------------
def _error_update(exc: Exception) -> Dict[str, Any]:
    return {
        "error": f"{type(exc).__name__}: {exc}",
        "current_stage": "failed",
    }


async def data_engineering_node(state: NexusState) -> Dict[str, Any]:
    session_id = state["session_id"]
    stage_event(
        session_id, 1, "data_engineering", "running",
        "Profiling columns, coercing stringified numbers and applying guardrails...", 8,
    )
    try:
        updates = await asyncio.to_thread(run_data_engineering, state)
    except Exception as exc:
        stage_event(
            session_id, 1, "data_engineering", "failed",
            f"Data engineering failed: {type(exc).__name__}: {exc}", 30,
        )
        return _error_update(exc)

    metadata = updates.get("data_metadata") or {}
    stage_event(
        session_id, 1, "data_engineering", "complete",
        (
            f"Cleaned dataset: {metadata.get('original_shape')} -> "
            f"{metadata.get('final_shape')}; "
            f"{len(metadata.get('dropped_columns') or [])} column(s) dropped, "
            f"{len(metadata.get('numeric_features') or [])} numeric and "
            f"{len(metadata.get('categorical_features') or [])} categorical features kept."
        ),
        30,
        detail={
            "target_column": metadata.get("target_column"),
            "final_shape": metadata.get("final_shape"),
            "dropped_columns": metadata.get("dropped_columns"),
        },
    )
    return updates


async def flaml_benchmark_node(state: NexusState) -> Dict[str, Any]:
    session_id = state["session_id"]
    stage_event(
        session_id, 2, "flaml_benchmark", "running",
        (
            "Running FLAML AutoML empirical search over real candidate estimators "
            f"with a {state.get('time_budget', settings.flaml_time_budget)}s budget..."
        ),
        35,
    )
    try:
        updates = await asyncio.to_thread(run_flaml_benchmark, state)
    except Exception as exc:
        stage_event(
            session_id, 2, "flaml_benchmark", "failed",
            f"FLAML benchmark failed: {type(exc).__name__}: {exc}", 75,
        )
        return _error_update(exc)

    benchmark = updates.get("benchmark_summary") or {}
    engine = benchmark.get("engine", "flaml.AutoML")
    fallback_note = " (deterministic sklearn fallback)" if benchmark.get("fallback_used") else ""
    stage_event(
        session_id, 2, "flaml_benchmark", "complete",
        (
            f"{engine}{fallback_note} selected '{benchmark.get('best_estimator')}' "
            f"for {updates.get('task_type')} with holdout "
            f"{json.dumps(benchmark.get('holdout') or {})}."
        ),
        75,
        detail={
            "task_type": updates.get("task_type"),
            "winning_algorithm": updates.get("winning_algorithm"),
            "best_config": updates.get("best_config"),
            "holdout": benchmark.get("holdout"),
        },
    )
    return updates


async def dashboard_generation_node(state: NexusState) -> Dict[str, Any]:
    session_id = state["session_id"]
    stage_event(
        session_id, 3, "dashboard_generation", "running",
        "Generating the standalone Streamlit prediction studio...", 82,
    )
    try:
        updates = await asyncio.to_thread(run_dashboard_generation, state)
    except Exception as exc:
        stage_event(
            session_id, 3, "dashboard_generation", "failed",
            f"Dashboard generation failed: {type(exc).__name__}: {exc}", 95,
        )
        return _error_update(exc)

    generator = (updates.get("benchmark_summary") or {}).get("dashboard_generator", "template")
    stage_event(
        session_id, 3, "dashboard_generation", "complete",
        f"Streamlit app written to generated_apps ({generator}).", 95,
    )
    return updates


def _route_after(state: NexusState) -> str:
    return "end" if state.get("error") else "continue"


def build_graph():
    builder = StateGraph(NexusState)
    builder.add_node("data_engineering", data_engineering_node)
    builder.add_node("flaml_benchmark", flaml_benchmark_node)
    builder.add_node("dashboard_generation", dashboard_generation_node)
    builder.set_entry_point("data_engineering")
    builder.add_conditional_edges(
        "data_engineering", _route_after,
        {"continue": "flaml_benchmark", "end": END},
    )
    builder.add_conditional_edges(
        "flaml_benchmark", _route_after,
        {"continue": "dashboard_generation", "end": END},
    )
    builder.add_edge("dashboard_generation", END)
    return builder.compile()


PIPELINE_GRAPH = None


# ---------------------------------------------------------------------------
# Result assembly & persistence
# ---------------------------------------------------------------------------
def build_result(session_id: str, state: NexusState, status: str) -> Dict[str, Any]:
    return sanitize_for_json(
        {
            "session_id": session_id,
            "status": status,
            "current_stage": state.get("current_stage"),
            "error": state.get("error"),
            "target_column": state.get("target_column"),
            "time_budget": state.get("time_budget"),
            "data_metadata": state.get("data_metadata") or {},
            "task_type": state.get("task_type"),
            "winning_algorithm": state.get("winning_algorithm"),
            "best_config": state.get("best_config") or {},
            "benchmark_summary": state.get("benchmark_summary") or {},
            "justification": state.get("justification"),
            "dashboard_code": state.get("dashboard_code"),
            "generated_script_path": state.get("generated_script_path"),
            "cleaned_file_path": state.get("cleaned_file_path"),
        }
    )


async def execute_pipeline(session_id: str, initial_state: NexusState) -> None:
    session = SESSIONS[session_id]
    session.status = "running"
    final_state: NexusState = dict(initial_state)
    try:
        final_state = await PIPELINE_GRAPH.ainvoke(initial_state)  # type: ignore[union-attr]
    except Exception as exc:  # graph-level failure
        session.status = "failed"
        session.error = f"{type(exc).__name__}: {exc}"
        session.result = build_result(session_id, final_state, "failed")
        write_json(results_path(session_id), session.result)
        emit(session_id, {"type": "error", "message": session.error, "progress": 100})
        return

    failed = bool(final_state.get("error"))
    status = "failed" if failed else "completed"
    session.status = status
    session.error = final_state.get("error")
    session.result = build_result(session_id, final_state, status)
    write_json(results_path(session_id), session.result)

    if failed:
        emit(
            session_id,
            {"type": "error", "message": session.error or "Unknown pipeline error", "progress": 100},
        )
        return

    benchmark = session.result.get("benchmark_summary") or {}
    emit(
        session_id,
        {
            "type": "complete",
            "progress": 100,
            "message": "Pipeline complete. Your Streamlit studio is ready.",
            "summary": {
                "task_type": session.result.get("task_type"),
                "winning_algorithm": session.result.get("winning_algorithm"),
                "primary_metric": benchmark.get("primary_metric"),
                "primary_metric_value": benchmark.get("primary_metric_value"),
                "feature_count": benchmark.get("feature_count"),
                "fallback_used": benchmark.get("fallback_used"),
            },
        },
    )


# ---------------------------------------------------------------------------
# App lifecycle
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(_: FastAPI):
    global PIPELINE_GRAPH
    ensure_directories()
    PIPELINE_GRAPH = build_graph()
    try:
        yield
    finally:
        stop_all_previews()


app = FastAPI(
    title="Nexus AutoML API",
    version="1.0.0",
    description=(
        "LLM-driven multi-agent architecture for dynamic predictive modeling: "
        "deterministic cleaning, FLAML empirical search and generated Streamlit studios."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


# ---------------------------------------------------------------------------
# Session restoration helpers
# ---------------------------------------------------------------------------
def _terminal_session_from_disk(session_id: str) -> Optional[PipelineSession]:
    payload = read_json(results_path(session_id))
    if not payload:
        return None
    session = PipelineSession(session_id=session_id)
    session.result = payload
    session.status = payload.get("status") or "completed"
    session.error = payload.get("error")
    if session.status == "failed":
        session.events.append(
            {"type": "error", "message": session.error or "Pipeline failed", "progress": 100}
        )
    else:
        benchmark = payload.get("benchmark_summary") or {}
        session.events.append(
            {
                "type": "complete",
                "progress": 100,
                "message": "Pipeline complete (restored from saved results).",
                "summary": {
                    "task_type": payload.get("task_type"),
                    "winning_algorithm": payload.get("winning_algorithm"),
                    "primary_metric": benchmark.get("primary_metric"),
                    "primary_metric_value": benchmark.get("primary_metric_value"),
                    "feature_count": benchmark.get("feature_count"),
                },
            }
        )
    return session


def get_session(session_id: str) -> PipelineSession:
    session = SESSIONS.get(session_id)
    if session is not None:
        return session
    restored = _terminal_session_from_disk(session_id)
    if restored is not None:
        return restored
    raise HTTPException(status_code=404, detail=f"Unknown session '{session_id}'.")


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "nexus-automl",
        "llm_configured": bool(settings.google_api_key),
        "default_time_budget": settings.flaml_time_budget,
        "cors_origins": settings.cors_origin_list,
    }


@app.post("/api/pipeline/start")
async def start_pipeline(
    file: UploadFile = File(...),
    intent: str = Form(...),
    target_column: Optional[str] = Form(None),
    time_budget: Optional[float] = Form(None),
) -> JSONResponse:
    filename = file.filename or "dataset.csv"
    if not filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files are supported.")
    if not intent or not intent.strip():
        raise HTTPException(status_code=400, detail="A business intent is required.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {settings.max_upload_mb} MB upload limit.",
        )

    session_id = uuid.uuid4().hex
    ensure_directories()
    try:
        raw_path = save_upload(session_id, filename, content)
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not store upload: {exc}") from exc

    session = PipelineSession(
        session_id=session_id,
        status="queued",
        loop=asyncio.get_running_loop(),
        wakeup=asyncio.Queue(),
    )
    SESSIONS[session_id] = session

    initial_state: NexusState = {
        "session_id": session_id,
        "raw_file_path": str(raw_path),
        "user_intent": intent.strip(),
        "target_column": (target_column or "").strip() or None,
        "time_budget": settings.clamp_time_budget(time_budget),
        "data_metadata": {},
        "best_config": {},
        "benchmark_summary": {},
        "current_stage": "queued",
        "error": None,
    }
    session.task = asyncio.create_task(execute_pipeline(session_id, initial_state))

    emit(
        session_id,
        {
            "type": "session",
            "session_id": session_id,
            "progress": 0,
            "message": "Session created. Starting the agent pipeline...",
            "stages": [
                {"agent": 1, "stage": "data_engineering", "label": "Data Engineering"},
                {"agent": 2, "stage": "flaml_benchmark", "label": "FLAML Empirical Search"},
                {"agent": 3, "stage": "dashboard_generation", "label": "Dashboard Code Generation"},
            ],
        },
    )

    return JSONResponse({"session_id": session_id, "status": "queued"}, status_code=202)


@app.get("/api/pipeline/stream/{session_id}")
async def stream_pipeline(session_id: str) -> StreamingResponse:
    session = get_session(session_id)

    async def event_stream():
        index = 0
        while True:
            while index < len(session.events):
                payload = session.events[index]
                index += 1
                yield f"data: {json.dumps(payload)}\n\n"
                if payload.get("type") in ("complete", "error"):
                    return
            if session.wakeup is None:
                return
            if session.status in ("completed", "failed") and index >= len(session.events):
                return
            try:
                await asyncio.wait_for(session.wakeup.get(), timeout=15.0)
            except asyncio.TimeoutError:
                yield ": keep-alive\n\n"
            except asyncio.CancelledError:  # client disconnected
                return

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "Access-Control-Allow-Origin": "*",
        },
    )


@app.get("/api/pipeline/results/{session_id}")
async def pipeline_results(session_id: str) -> JSONResponse:
    session = get_session(session_id)
    if session.result is None:
        payload = read_json(results_path(session_id))
        if payload:
            session.result = payload
    if session.result is None:
        return JSONResponse(
            {
                "session_id": session_id,
                "status": session.status,
                "progress": 0,
                "message": "Pipeline is still running.",
                "data_metadata": {},
                "benchmark_summary": {},
                "best_config": {},
                "dashboard_code": None,
            },
            status_code=202,
        )
    return JSONResponse(session.result)


@app.get("/api/pipeline/download/{session_id}")
async def download_dashboard(session_id: str) -> FileResponse:
    session = SESSIONS.get(session_id)
    script_path: Optional[Path] = None
    if session and session.result:
        candidate = session.result.get("generated_script_path")
        if candidate:
            script_path = Path(candidate)
    if script_path is None or not script_path.exists():
        fallback = generated_app_path(session_id)
        if fallback.exists():
            script_path = fallback
    if script_path is None or not script_path.exists():
        raise HTTPException(
            status_code=404,
            detail="No generated dashboard is available for this session yet.",
        )
    return FileResponse(
        path=script_path,
        media_type="text/x-python",
        filename=f"auto_dashboard_{session_id}.py",
    )


@app.post("/api/pipeline/preview/{session_id}")
async def preview_dashboard(session_id: str) -> Dict[str, Any]:
    """Start the generated Streamlit studio on a local port and return its URL."""
    session = SESSIONS.get(session_id)
    script: Optional[Path] = None
    if session and session.result and session.result.get("generated_script_path"):
        candidate = Path(session.result["generated_script_path"])
        if candidate.exists():
            script = candidate
    if script is None:
        fallback = generated_app_path(session_id)
        if fallback.exists():
            script = fallback
    if script is None:
        raise HTTPException(
            status_code=404,
            detail="No generated dashboard is available for this session yet.",
        )
    return await asyncio.to_thread(_start_preview, session_id, script)


@app.get("/api/pipeline/artifacts/{session_id}/cleaned")
async def download_cleaned_dataset(session_id: str) -> FileResponse:
    session = SESSIONS.get(session_id)
    candidate: Optional[Path] = None
    if session and session.result and session.result.get("cleaned_file_path"):
        candidate = Path(session.result["cleaned_file_path"])
    if candidate is None or not candidate.exists():
        candidate = clean_data_path(session_id)
    if not candidate.exists():
        raise HTTPException(status_code=404, detail="Cleaned dataset not available.")
    return FileResponse(
        path=candidate,
        media_type="text/csv",
        filename=f"clean_{session_id}.csv",
    )


@app.get("/api/pipeline/artifacts/{session_id}/raw-head")
async def raw_head(session_id: str) -> Dict[str, Any]:
    """Small debug helper: path metadata for the uploaded dataset."""
    raw_candidates = list(settings.raw_data_dir.glob(f"{session_id}_*.csv"))
    if not raw_candidates:
        raise HTTPException(status_code=404, detail="Raw dataset not found.")
    return {"session_id": session_id, "raw_file_path": str(raw_candidates[0])}


@app.get("/")
async def root() -> Dict[str, str]:
    return {
        "service": "Nexus AutoML API",
        "docs": "/docs",
        "health": "/api/health",
    }
