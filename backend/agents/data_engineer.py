"""Agent 1 - deterministic data cleaning, profiling and guardrails.

No LLM is involved in this stage on purpose: cleaning decisions must be
reproducible and explainable for an empirical benchmark to be trustworthy.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple

import numpy as np
import pandas as pd

from core.config import settings
from core.state import NexusState
from utils.file_handlers import (
    clean_data_path,
    resolve_target_column,
    sanitize_for_json,
)

MAX_MISSING_RATIO = 0.60
ID_UNIQUENESS_RATIO = 0.95
NUMERIC_LIKE_RATIO = 0.95
SAMPLE_ROW_COUNT = 5

ID_NAME_PATTERN = re.compile(
    r"(?:id|uuid|guid|index|pk|key|row_?id)$|^unnamed",
    re.IGNORECASE,
)
NUMERIC_NOISE_PATTERN = re.compile(r"[$€£¥₹%,]")


def _strip_object_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Trim surrounding whitespace and turn empty strings into NaN."""
    for column in df.columns:
        series = df[column]
        if series.dtype == object or isinstance(series.dtype, pd.StringDtype):
            stripped = series.map(lambda value: value.strip() if isinstance(value, str) else value)
            df[column] = stripped.replace({"": np.nan})
    return df


def _coerce_numeric_like_columns(df: pd.DataFrame) -> Tuple[pd.DataFrame, List[str]]:
    """Convert stringified numbers (" 42.5 ", "$1,200", "12%") to floats.

    Only columns where at least 95% of the non-null values parse as numbers are
    converted, so genuine categorical strings are preserved.
    """
    coerced: List[str] = []
    for column in list(df.select_dtypes(include=["object", "string"]).columns):
        series = df[column]
        non_null = int(series.notna().sum())
        if non_null == 0:
            continue
        text = series.astype("string").str.strip()
        text = text.str.replace(NUMERIC_NOISE_PATTERN, "", regex=True)
        numeric = pd.to_numeric(text, errors="coerce")
        share = float(numeric.notna().sum()) / max(non_null, 1)
        if share >= NUMERIC_LIKE_RATIO:
            df[column] = numeric
            coerced.append(str(column))
    return df, coerced


def _drop_low_quality_columns(
    df: pd.DataFrame, target: str
) -> Tuple[pd.DataFrame, List[Dict[str, str]]]:
    """Drop mostly-empty and identifier-like columns, never the target."""
    dropped: List[Dict[str, str]] = []
    row_count = max(len(df), 1)
    missing_ratio = df.isna().mean()

    for column in list(df.columns):
        if column == target:
            continue
        ratio = float(missing_ratio[column])
        if ratio > MAX_MISSING_RATIO:
            dropped.append(
                {
                    "column": str(column),
                    "reason": f"{ratio * 100:.1f}% missing (threshold {MAX_MISSING_RATIO * 100:.0f}%)",
                }
            )
            df = df.drop(columns=[column])

    for column in list(df.columns):
        if column == target:
            continue
        series = df[column]
        if not (series.dtype == object or isinstance(series.dtype, pd.StringDtype)):
            continue
        non_null = series.dropna()
        if non_null.empty:
            dropped.append({"column": str(column), "reason": "empty column"})
            df = df.drop(columns=[column])
            continue
        uniques = int(non_null.nunique())
        uniqueness = uniques / row_count
        average_length = float(non_null.astype(str).str.len().mean())
        looks_like_id = bool(ID_NAME_PATTERN.search(str(column)))
        # High-cardinality text that is ID-named or contains long free-text
        # values is an identifier, not a predictive feature.
        if uniqueness > ID_UNIQUENESS_RATIO and (looks_like_id or average_length >= 12):
            dropped.append(
                {
                    "column": str(column),
                    "reason": (
                        f"identifier-like: {uniqueness * 100:.1f}% unique values"
                        f"{', ID naming pattern' if looks_like_id else ''}"
                    ),
                }
            )
            df = df.drop(columns=[column])

    return df, dropped


def _impute(df: pd.DataFrame, target: str) -> pd.DataFrame:
    """Median-impute numerics, mode-impute categoricals (never the target)."""
    for column in df.columns:
        if column == target:
            continue
        series = df[column]
        if pd.api.types.is_numeric_dtype(series):
            if series.isna().any():
                median = series.median()
                if pd.isna(median):
                    median = 0.0
                df[column] = series.fillna(median)
        else:
            if series.isna().any():
                modes = series.mode(dropna=True)
                fill_value = modes.iloc[0] if not modes.empty else "Missing"
                df[column] = series.fillna(fill_value)
    return df


def _column_profiles(df: pd.DataFrame, target: str) -> List[Dict[str, Any]]:
    profiles: List[Dict[str, Any]] = []
    for column in df.columns:
        series = df[column]
        is_numeric = bool(pd.api.types.is_numeric_dtype(series))
        profiles.append(
            {
                "name": str(column),
                "dtype": str(series.dtype),
                "role": "numeric" if is_numeric else "categorical",
                "missing_pct": round(float(series.isna().mean()) * 100, 2),
                "unique": int(series.nunique(dropna=True)),
                "is_target": column == target,
            }
        )
    return profiles


def run_data_engineering(state: NexusState) -> Dict[str, Any]:
    """Clean the raw CSV and return the cleaned path plus a metadata report."""
    raw_path = state.get("raw_file_path")
    if not raw_path:
        raise ValueError("No raw dataset path was provided to the data engineer.")
    target = resolve_target_column(
        # Peek at the header only; the full read follows.
        pd.read_csv(raw_path, nrows=0).columns,
        state.get("target_column"),
        state.get("user_intent"),
    )

    df = pd.read_csv(raw_path, low_memory=False)
    if df.empty:
        raise ValueError("The uploaded CSV contains no rows.")

    original_shape = list(df.shape)
    df = df.dropna(axis=1, how="all")
    df = _strip_object_columns(df)
    df, coerced_columns = _coerce_numeric_like_columns(df)
    df, dropped_columns = _drop_low_quality_columns(df, target)
    df = _impute(df, target)

    # Only now are rows with a missing target removed (after feature imputation).
    rows_before = len(df)
    df = df[df[target].notna()].reset_index(drop=True)
    rows_dropped = rows_before - len(df)
    if df.empty:
        raise ValueError(
            f"Every row has a missing target ('{target}'); there is nothing to model."
        )

    numeric_features = [
        str(column) for column in df.columns if pd.api.types.is_numeric_dtype(df[column])
    ]
    categorical_features = [
        str(column) for column in df.columns if column not in numeric_features
    ]

    destination = clean_data_path(state["session_id"])
    destination.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(destination, index=False)

    sample_rows = sanitize_for_json(df.head(SAMPLE_ROW_COUNT).to_dict(orient="records"))

    metadata: Dict[str, Any] = {
        "original_shape": original_shape,
        "final_shape": list(df.shape),
        "rows_dropped": rows_dropped,
        "dropped_columns": dropped_columns,
        "numeric_features": [f for f in numeric_features if f != target],
        "categorical_features": [f for f in categorical_features if f != target],
        "columns": _column_profiles(df, target),
        "target_column": target,
        "numeric_like_coerced": coerced_columns,
        "sample_rows": sample_rows,
        "missing_value_strategy": {
            "numeric": "median",
            "categorical": "most frequent value",
            "rows": "dropped only when the target is missing",
        },
        "guardrails": {
            "max_missing_ratio": MAX_MISSING_RATIO,
            "id_uniqueness_ratio": ID_UNIQUENESS_RATIO,
        },
    }

    return {
        "target_column": target,
        "cleaned_file_path": str(destination),
        "data_metadata": metadata,
        "current_stage": "data_engineering_complete",
        "error": None,
    }
