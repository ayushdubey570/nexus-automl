"""Filesystem, JSON and small text helpers shared by the agents."""

from __future__ import annotations

import json
import math
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence

import numpy as np
import pandas as pd

from core.config import settings

SAFE_NAME_PATTERN = re.compile(r"[^A-Za-z0-9._-]+")
CODE_FENCE_PATTERN = re.compile(r"^\s*```[a-zA-Z0-9_+-]*\s*$", re.MULTILINE)
INLINE_FENCE_PATTERN = re.compile(r"```[a-zA-Z0-9_+-]*\s*\n?(.*?)```", re.DOTALL)

TARGET_HINTS = (
    "churn",
    "target",
    "label",
    "class",
    "outcome",
    "response",
    "default",
    "fraud",
    "price",
    "sales",
    "revenue",
    "y",
)


# ---------------------------------------------------------------------------
# Directories & paths
# ---------------------------------------------------------------------------
def ensure_directories() -> None:
    """Create every workspace directory the pipeline writes to."""
    for directory in settings.all_workspace_dirs():
        directory.mkdir(parents=True, exist_ok=True)


def raw_data_path(session_id: str, filename: str) -> Path:
    safe_name = SAFE_NAME_PATTERN.sub("_", Path(filename).name) or "dataset.csv"
    if not safe_name.lower().endswith(".csv"):
        safe_name = f"{safe_name}.csv"
    return settings.raw_data_dir / f"{session_id}_{safe_name}"


def clean_data_path(session_id: str) -> Path:
    return settings.clean_data_dir / f"clean_{session_id}.csv"


def generated_app_path(session_id: str) -> Path:
    return settings.generated_apps_dir / f"auto_dashboard_{session_id}.py"


def results_path(session_id: str) -> Path:
    return settings.results_dir / f"{session_id}.json"


def save_upload(session_id: str, filename: str, content: bytes) -> Path:
    """Persist an uploaded CSV and return its path."""
    ensure_directories()
    destination = raw_data_path(session_id, filename)
    destination.write_bytes(content)
    return destination


# ---------------------------------------------------------------------------
# JSON sanitising (numpy / pandas / pathlib -> plain JSON types)
# ---------------------------------------------------------------------------
def sanitize_for_json(value: Any) -> Any:
    """Recursively convert arbitrary Python objects into JSON-safe values."""
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return None if math.isnan(value) or math.isinf(value) else value
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        number = float(value)
        return None if math.isnan(number) or math.isinf(number) else number
    if isinstance(value, np.ndarray):
        return [sanitize_for_json(item) for item in value.tolist()]
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, pd.Series):
        return [sanitize_for_json(item) for item in value.tolist()]
    if isinstance(value, pd.DataFrame):
        return [sanitize_for_json(row) for row in value.to_dict(orient="records")]
    if isinstance(value, dict):
        return {str(key): sanitize_for_json(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [sanitize_for_json(item) for item in value]
    if hasattr(value, "item"):
        try:
            return sanitize_for_json(value.item())
        except (ValueError, TypeError):
            pass
    return str(value)


def write_json(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(sanitize_for_json(payload), indent=2), encoding="utf-8")


def read_json(path: Path) -> Optional[Dict[str, Any]]:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------
def strip_code_fences(text: str) -> str:
    """Remove Markdown ``` fences (and any language hint) from LLM output."""
    if not text:
        return ""
    cleaned = text.strip()
    fenced_blocks = INLINE_FENCE_PATTERN.findall(cleaned)
    if fenced_blocks:
        # Use the longest block: that is the actual script, not an example.
        cleaned = max(fenced_blocks, key=len)
    lines = [line for line in cleaned.splitlines() if not CODE_FENCE_PATTERN.match(line)]
    return "\n".join(lines).strip()


def python_string_literal(value: str) -> str:
    """Safely embed an arbitrary string in generated Python source."""
    return json.dumps(value or "")


# ---------------------------------------------------------------------------
# Target column resolution
# ---------------------------------------------------------------------------
def _normalise(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(name).lower()).strip()


def resolve_target_column(
    columns: Sequence[str],
    requested: Optional[str],
    user_intent: Optional[str],
) -> str:
    """Resolve the target column from the request, the intent text or heuristics."""
    column_list: List[str] = [str(column) for column in columns]
    if not column_list:
        raise ValueError("The dataset has no columns to model.")

    lookup = {_normalise(column): column for column in column_list}

    if requested:
        candidate = str(requested).strip()
        if candidate in column_list:
            return candidate
        if _normalise(candidate) in lookup:
            return lookup[_normalise(candidate)]
        for column in column_list:
            if column.lower() == candidate.lower():
                return column
        raise ValueError(
            f"Requested target column '{candidate}' was not found. "
            f"Available columns: {', '.join(column_list)}"
        )

    intent = (user_intent or "").lower()
    if intent:
        # Longest subset match wins so `monthly_charges` beats `charges`.
        matches = [
            column
            for column in column_list
            if _normalise(column) and _normalise(column) in _normalise(intent)
        ]
        if matches:
            return max(matches, key=lambda column: len(column))

    for hint in TARGET_HINTS:
        for column in column_list:
            normalised = _normalise(column)
            if normalised == hint or normalised.endswith(f" {hint}") or normalised.startswith(f"{hint} "):
                return column

    # Sensible default: the last column is the conventional label position.
    return column_list[-1]


def unique_columns(columns: Iterable[Any]) -> List[str]:
    seen: set[str] = set()
    result: List[str] = []
    for column in columns:
        name = str(column)
        if name in seen:
            continue
        seen.add(name)
        result.append(name)
    return result
