"""Agent 2 - empirical model search with FLAML inside the LangGraph pipeline.

The LLM never picks an algorithm here: FLAML benchmarks real candidates under a
strict wall-clock budget, and the LLM only explains the measured outcome.
"""

from __future__ import annotations

import importlib.util
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder

from agents.dashboard_coder import generate_text_detailed
from core.config import settings
from core.state import NexusState
from utils.file_handlers import (
    clean_data_path,
    resolve_target_column,
    sanitize_for_json,
)

CLASSIFICATION_HINTS = (
    "classif",
    "churn",
    "fraud",
    "spam",
    "yes/no",
    "binary",
    "diagnos",
    "survive",
    "default",
    "category",
    "label",
)
REGRESSION_HINTS = ("regress", "predict price", "forecast", "continuous", "revenue", "sales")


def _module_available(module_name: str) -> bool:
    return importlib.util.find_spec(module_name) is not None


def _estimator_candidates(task: str, time_budget: float = 30.0, rows: int = 0) -> List[str]:
    """Candidate estimator families that are actually installed.

    The list adapts to the task, the installed libraries and the search budget,
    so the same pipeline works for small tabular data and larger datasets without
    hard-coded dataset assumptions.
    """
    has_xgboost = _module_available("xgboost")
    has_catboost = _module_available("catboost")
    core: List[str] = []
    if _module_available("lightgbm"):
        core.append("lgbm")
    core.append("rf")
    core.append("extra_tree")
    if has_xgboost:
        core.append("xgboost")
    if task == "classification":
        core.append("lrl1")

    # Extra families need enough budget to be tried fairly; with a very short
    # budget they would only steal time from the core learners.
    if time_budget < 15:
        return core
    extended = list(core)
    if has_xgboost:
        extended.append("xgb_limitdepth")
    if has_catboost:
        extended.append("catboost")
    if task == "classification":
        extended.append("lrl2")
        if rows >= 150:
            extended.append("kneighbor")
    else:
        extended.append("sgd")
    # ``rf`` is always available, so the list is never empty.
    return extended


def _core_estimators(task: str) -> List[str]:
    """Small safe fallback list if FLAML rejects an extended candidate."""
    safe: List[str] = []
    if _module_available("lightgbm"):
        safe.append("lgbm")
    safe.extend(["rf", "extra_tree"])
    if task == "classification":
        safe.append("lrl1")
    return safe


def infer_task_type(series: pd.Series, target_name: str, user_intent: str) -> str:
    """Classify the modelling task from the target's dtype and semantics."""
    intent = f"{user_intent or ''} {target_name or ''}".lower()
    if any(hint in intent for hint in REGRESSION_HINTS) and not pd.api.types.is_bool_dtype(series):
        if not series.dtype == object:
            return "regression"

    if pd.api.types.is_bool_dtype(series):
        return "classification"
    if series.dtype == object or isinstance(series.dtype, pd.CategoricalDtype) or str(series.dtype) == "category":
        return "classification"
    if pd.api.types.is_numeric_dtype(series):
        unique_count = int(series.nunique(dropna=True))
        classification_intent = any(hint in intent for hint in CLASSIFICATION_HINTS)
        if unique_count <= 12 and (classification_intent or unique_count <= 2):
            return "classification"
        return "regression"
    return "classification"


def _encode_features(X: pd.DataFrame) -> Tuple[pd.DataFrame, Dict[str, List[str]]]:
    """Ordinal-encode categorical columns, mirroring the generated dashboard."""
    encoded = X.copy()
    categories: Dict[str, List[str]] = {}
    for column in encoded.columns:
        if pd.api.types.is_numeric_dtype(encoded[column]):
            continue
        encoder = LabelEncoder()
        values = encoded[column].where(encoded[column].notna(), "Missing").astype(str)
        encoded[column] = encoder.fit_transform(values)
        categories[str(column)] = [str(item) for item in encoder.classes_]
    return encoded, categories


def _feature_schema(
    X: pd.DataFrame, categories: Dict[str, List[str]]
) -> List[Dict[str, Any]]:
    schema: List[Dict[str, Any]] = []
    for column in X.columns:
        name = str(column)
        schema.append(
            {
                "name": name,
                "kind": "categorical" if name in categories else "numeric",
                "dtype": str(X[column].dtype),
                "unique": int(X[column].nunique(dropna=True)),
                "categories": categories.get(name, [])[:40],
            }
        )
    return schema


def _split(
    X: pd.DataFrame, y: pd.Series, task: str
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.Series, pd.Series]:
    stratify = None
    if task == "classification" and len(y) >= 40:
        counts = np.bincount(np.asarray(y, dtype=int))
        if counts.size and counts.min() >= 2:
            stratify = y
    return train_test_split(
        X,
        y,
        test_size=settings.test_size,
        random_state=settings.random_state,
        stratify=stratify,
    )


def _holdout_metrics(task: str, y_true, y_pred, y_proba=None) -> Dict[str, float]:
    if task == "classification":
        metrics = {
            "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
            "precision_weighted": round(
                float(
                    precision_score(
                        y_true, y_pred, average="weighted", zero_division=0
                    )
                ),
                4,
            ),
            "recall_weighted": round(
                float(
                    recall_score(y_true, y_pred, average="weighted", zero_division=0)
                ),
                4,
            ),
            "f1_weighted": round(
                float(f1_score(y_true, y_pred, average="weighted", zero_division=0)),
                4,
            ),
        }
        if y_proba is not None:
            try:
                classes = np.unique(np.asarray(y_true))
                if len(classes) == 2:
                    metrics["roc_auc"] = round(
                        float(roc_auc_score(y_true, np.asarray(y_proba)[:, 1])), 4
                    )
                else:
                    metrics["roc_auc"] = round(
                        float(
                            roc_auc_score(
                                y_true,
                                y_proba,
                                multi_class="ovr",
                                average="weighted",
                            )
                        ),
                        4,
                    )
            except Exception:
                pass
        return metrics
    return {
        "r2": round(float(r2_score(y_true, y_pred)), 4),
        "mae": round(float(mean_absolute_error(y_true, y_pred)), 4),
        "rmse": round(float(np.sqrt(mean_squared_error(y_true, y_pred))), 4),
    }


def _primary_metric(task: str, holdout: Dict[str, float]) -> Tuple[str, float]:
    if task == "classification":
        return "accuracy", holdout.get("accuracy", 0.0)
    return "r2", holdout.get("r2", 0.0)


def _sanitize_config(config: Any) -> Dict[str, Any]:
    if not isinstance(config, dict):
        return {}
    clean: Dict[str, Any] = {}
    for key, value in config.items():
        clean[str(key)] = sanitize_for_json(value)
    return clean


def _benchmark_justification(
    task: str, target: str, benchmark: Dict[str, Any], reason: str
) -> str:
    """Deterministic rationale for a completed FLAML search."""
    holdout = benchmark.get("holdout") or {}
    holdout_text = ", ".join(f"{key}={value}" for key, value in holdout.items()) or "not available"
    loss = benchmark.get("best_loss")
    loss_text = f"{float(loss):.4f}" if isinstance(loss, (int, float)) else "n/a"
    return (
        f"FLAML empirically compared {benchmark.get('models_tried')} estimator families "
        f"on '{target}' as a {task} task within a {benchmark.get('time_budget_seconds')}s budget. "
        f"The winner, {benchmark.get('best_estimator')}, minimised the "
        f"{benchmark.get('metric')} search loss to {loss_text} (lower is better), "
        f"and scored {holdout_text} on the {int(settings.test_size * 100)}% holdout split. {reason}"
    )


def _baseline_justification(
    task: str,
    target: str,
    estimator: str,
    score: float,
    metric: str,
    holdout: Dict[str, float],
    reason: str,
) -> str:
    """Deterministic rationale for the scikit-learn fallback."""
    holdout_text = ", ".join(f"{key}={value}" for key, value in holdout.items())
    return (
        f"Nexus fell back to a deterministic scikit-learn baseline on '{target}' "
        f"as a {task} task. {estimator} achieved {metric}={score:.4f} and scored "
        f"{holdout_text} on the {int(settings.test_size * 100)}% holdout split. {reason}"
    )


def _explain_with_llm(
    task: str,
    target: str,
    benchmark: Dict[str, Any],
    user_intent: str,
    metadata: Dict[str, Any],
) -> Dict[str, Optional[str]]:
    """Ask Gemini to explain the measured benchmark; deterministic fallback."""
    best = benchmark.get("best_estimator")
    metric = benchmark.get("metric")
    holdout = benchmark.get("holdout", {})
    leaderboard = benchmark.get("leaderboard", [])[:5]
    not_evaluated = benchmark.get("estimators_not_evaluated") or []
    prompt = f"""You are writing the model-selection rationale for an AutoML platform.
Ground every claim ONLY in the measured numbers below; do not invent metrics.

Business intent: {user_intent or 'not provided'}
Dataset shape after cleaning: {metadata.get('final_shape')}
Target column: {target}
Task type: {task}
FLAML time budget: {benchmark.get('time_budget_seconds')} seconds
Estimators considered: {benchmark.get('estimators_considered')}
Estimators not reached within the budget: {not_evaluated or 'none'}
Winning estimator: {best}
Optimisation metric: {metric} (lower loss is better)
Best search loss: {benchmark.get('best_loss')}
Best config: {benchmark.get('best_config')}
Benchmark leaderboard (best loss per estimator): {leaderboard}
Holdout test metrics: {holdout}

Write 2-3 short paragraphs of plain prose (no markdown, no code fences, no
bullet lists). Explain what the empirical search compared, why the winner is a
defensible choice given its measured loss and holdout behaviour, one concrete
limitation of a {benchmark.get('time_budget_seconds')}s search budget, and a
practical recommendation for the next experiment. Cite the actual numbers."""
    text, model_used, error = generate_text_detailed(
        prompt, model_name=settings.gemini_reasoning_model, temperature=0.2
    )
    if text:
        return {
            "text": " ".join(text.split()),
            "source": "gemini",
            "model": model_used,
            "error": None,
        }
    reason = (
        "Gemini was unavailable, so this deterministic summary reports the measured "
        "FLAML search results directly."
    )
    return {
        "text": _benchmark_justification(task, target, benchmark, reason),
        "source": "deterministic-fallback",
        "model": None,
        "error": error,
    }


def _sklearn_fallback(
    task: str,
    target: str,
    X_train: pd.DataFrame,
    X_test: pd.DataFrame,
    y_train: pd.Series,
    y_test: pd.Series,
    feature_schema: List[Dict[str, Any]],
    time_budget: float,
    reason: str,
) -> Dict[str, Any]:
    """Resilient scikit-learn baseline if FLAML cannot complete."""
    estimator = (
        RandomForestClassifier(
            n_estimators=300,
            max_depth=None,
            min_samples_leaf=1,
            random_state=settings.random_state,
            class_weight="balanced_subsample",
            n_jobs=-1,
        )
        if task == "classification"
        else RandomForestRegressor(
            n_estimators=300,
            max_depth=None,
            min_samples_leaf=1,
            random_state=settings.random_state,
            n_jobs=-1,
        )
    )
    estimator.fit(X_train, y_train)
    predictions = estimator.predict(X_test)
    y_proba = None
    if task == "classification" and hasattr(estimator, "predict_proba"):
        try:
            y_proba = estimator.predict_proba(X_test)
        except Exception:
            y_proba = None
    holdout = _holdout_metrics(task, y_test, predictions, y_proba)
    metric, primary = _primary_metric(task, holdout)
    config = {
        "n_estimators": 300,
        "max_depth": None,
        "min_samples_leaf": 1,
        "random_state": settings.random_state,
    }
    estimator_name = "rf"
    benchmark = {
        "engine": "scikit-learn RandomForest baseline",
        "task": task,
        "metric": metric,
        "primary_metric": metric,
        "primary_metric_value": primary,
        "time_budget_seconds": time_budget,
        "estimators_considered": [estimator_name],
        "models_tried": 1,
        "best_estimator": estimator_name,
        "best_loss": primary,
        "best_config": config,
        "leaderboard": [
            {"estimator": estimator_name, "loss": primary, "metric": metric, "config": config}
        ],
        "holdout": holdout,
        "feature_count": int(X_train.shape[1]),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "feature_schema": feature_schema,
        "target_classes": sorted(map(str, pd.unique(y_test.astype(str)))),
        "fallback_used": True,
        "fallback_reason": reason,
    }
    justification = _baseline_justification(
        task,
        target,
        estimator_name,
        primary,
        metric,
        holdout,
        f"FLAML could not complete ({reason}), so the deterministic RandomForest baseline was benchmarked instead.",
    )
    benchmark["justification_source"] = "deterministic-fallback"
    return {
        "task_type": task,
        "winning_algorithm": estimator_name,
        "best_config": config,
        "benchmark_summary": benchmark,
        "justification": justification,
        "current_stage": "flaml_benchmark_complete",
        "error": None,
    }


def run_flaml_benchmark(state: NexusState) -> Dict[str, Any]:
    """Run FLAML over real candidates, evaluate on holdout, explain the result."""
    cleaned_path = state.get("cleaned_file_path")
    if not cleaned_path:
        cleaned_path = str(clean_data_path(state["session_id"]))
    df = pd.read_csv(cleaned_path, low_memory=False)

    target = resolve_target_column(
        df.columns, state.get("target_column"), state.get("user_intent")
    )
    if target not in df.columns:
        raise ValueError(f"Resolved target '{target}' is not present in the dataset.")

    df = df[df[target].notna()].reset_index(drop=True)
    if len(df) < 25:
        raise ValueError(
            f"Only {len(df)} usable rows remain after removing missing targets; "
            "at least 25 are required for a trustworthy benchmark."
        )

    time_budget = settings.clamp_time_budget(state.get("time_budget"))
    task = infer_task_type(df[target], target, state.get("user_intent") or "")
    X_raw = df.drop(columns=[target])
    if X_raw.shape[1] == 0:
        raise ValueError("The dataset has no feature columns left after cleaning.")

    X, categories = _encode_features(X_raw)
    schema = _feature_schema(X, categories)
    target_labels = df[target].astype(str)

    if task == "classification":
        label_encoder = LabelEncoder()
        y = pd.Series(
            label_encoder.fit_transform(target_labels), name=target, dtype="int64"
        )
        class_names = [str(item) for item in label_encoder.classes_]
        if len(class_names) < 2:
            raise ValueError(
                f"Target '{target}' has a single class after cleaning; "
                "classification needs at least two classes."
            )
    else:
        y = pd.to_numeric(df[target], errors="coerce")
        keep = y.notna().to_numpy()
        X = X.loc[keep].reset_index(drop=True)
        y = y.loc[keep].reset_index(drop=True).astype(float)
        class_names = []

    X_train, X_test, y_train, y_test = _split(X, y, task)

    metric = "accuracy" if task == "classification" else "r2"
    estimators = _estimator_candidates(task, time_budget, len(X_train))
    flaml_error: Optional[str] = None
    automl = None

    search_validation = "flaml auto split"
    use_cv = len(X_train) >= 150
    if task == "classification" and use_cv:
        class_counts = np.bincount(np.asarray(y_train, dtype=int))
        use_cv = bool(class_counts.size and int(class_counts.min()) >= 5)

    try:
        from flaml import AutoML

        fit_kwargs: Dict[str, Any] = {
            "X_train": X_train,
            "y_train": y_train,
            "task": task,
            "time_budget": int(round(time_budget)),
            "metric": metric,
            "estimator_list": estimators,
            "verbose": 0,
            "seed": settings.random_state,
            "early_stop": True,
            "log_file_name": str(settings.logs_dir / f"flaml_{state['session_id']}.log"),
        }
        if use_cv:
            # A single holdout slice is noisy on small datasets. Select the
            # winner with 5-fold CV inside the training split only; the
            # reported metrics still come from the untouched holdout split.
            fit_kwargs["eval_method"] = "cv"
            fit_kwargs["n_splits"] = 5
            search_validation = "5-fold CV on the training split"

        automl = AutoML()
        try:
            automl.fit(**fit_kwargs)
        except TypeError:
            # Older FLAML builds may reject the CV arguments; retry plainly.
            for key in ("eval_method", "n_splits"):
                fit_kwargs.pop(key, None)
            search_validation = "flaml auto split"
            automl = AutoML()
            try:
                automl.fit(**fit_kwargs)
            except Exception:
                # An extended estimator may be unsupported; retry with the
                # small always-supported core list before giving up.
                safe = _core_estimators(task)
                if safe == fit_kwargs.get("estimator_list"):
                    raise
                estimators = safe
                fit_kwargs["estimator_list"] = estimators
                automl = AutoML()
                automl.fit(**fit_kwargs)
        except Exception as first_exc:
            # If an extended candidate is rejected (missing library, unsupported
            # estimator name), retry once with the safe core list.
            safe = _core_estimators(task)
            if safe == estimators:
                raise first_exc
            estimators = safe
            retry_kwargs = dict(fit_kwargs)
            retry_kwargs["estimator_list"] = estimators
            automl = AutoML()
            try:
                automl.fit(**retry_kwargs)
            except Exception:
                raise first_exc
    except Exception as exc:  # unsupported dtype, tight budget, missing wheel...
        flaml_error = f"{type(exc).__name__}: {exc}"
        automl = None

    if automl is None or getattr(automl, "best_estimator", None) is None:
        reason = flaml_error or "FLAML returned no fitted estimator."
        return _sklearn_fallback(
            task,
            target,
            X_train,
            X_test,
            y_train,
            y_test,
            schema,
            time_budget,
            reason,
        )

    try:
        predictions = automl.predict(X_test)
    except Exception as exc:
        return _sklearn_fallback(
            task,
            target,
            X_train,
            X_test,
            y_train,
            y_test,
            schema,
            time_budget,
            f"prediction failed after search ({type(exc).__name__}: {exc})",
        )

    y_proba = None
    if task == "classification" and hasattr(automl, "predict_proba"):
        try:
            y_proba = automl.predict_proba(X_test)
        except Exception:
            y_proba = None
    holdout = _holdout_metrics(task, y_test, predictions, y_proba)
    primary_metric, primary_value = _primary_metric(task, holdout)

    best_config = _sanitize_config(getattr(automl, "best_config", {}))
    best_estimator = str(getattr(automl, "best_estimator", "rf"))
    best_loss = sanitize_for_json(getattr(automl, "best_loss", None))

    leaderboard: List[Dict[str, Any]] = []
    losses = getattr(automl, "best_loss_per_estimator", None) or {}
    configs = getattr(automl, "best_config_per_estimator", None) or {}
    for estimator_name, loss in losses.items():
        leaderboard.append(
            {
                "estimator": str(estimator_name),
                "loss": sanitize_for_json(loss),
                "metric": metric,
                "config": _sanitize_config(configs.get(estimator_name, {})),
            }
        )
    # Make sure a freshly expanded candidate list is visible even when FLAML has
    # not reached a family inside the budget.
    seen = {row["estimator"] for row in leaderboard}
    for estimator_name in estimators:
        if estimator_name not in seen:
            leaderboard.append(
                {
                    "estimator": str(estimator_name),
                    "loss": None,
                    "metric": metric,
                    "config": {},
                }
            )
    leaderboard.sort(key=lambda row: (row["loss"] is None, row["loss"]))
    evaluated = [row for row in leaderboard if row["loss"] is not None]
    not_evaluated = [row["estimator"] for row in leaderboard if row["loss"] is None]
    if not leaderboard:
        leaderboard = [
            {
                "estimator": best_estimator,
                "loss": best_loss,
                "metric": metric,
                "config": best_config,
            }
        ]

    search_seconds = sanitize_for_json(getattr(automl, "time_to_find_best_model", None))

    benchmark: Dict[str, Any] = {
        "engine": "flaml.AutoML",
        "task": task,
        "metric": metric,
        "primary_metric": primary_metric,
        "primary_metric_value": primary_value,
        "time_budget_seconds": time_budget,
        "estimators_considered": estimators,
        "models_tried": max(1, len(evaluated)),
        "estimators_not_evaluated": not_evaluated,
        "best_estimator": best_estimator,
        "best_loss": best_loss,
        "best_config": best_config,
        "leaderboard": leaderboard,
        "holdout": holdout,
        "feature_count": int(X_train.shape[1]),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "feature_schema": schema,
        "target_classes": class_names,
        "search_seconds": search_seconds,
        "search_validation": search_validation,
        "fallback_used": False,
    }

    metadata = state.get("data_metadata") or {}
    explanation = _explain_with_llm(
        task, target, benchmark, state.get("user_intent") or "", metadata
    )
    justification = explanation.get("text") or _benchmark_justification(
        task, target, benchmark, ""
    )
    benchmark["justification_source"] = explanation.get("source") or "deterministic-fallback"
    benchmark["justification_model"] = explanation.get("model")
    if explanation.get("error"):
        benchmark["justification_error"] = explanation.get("error")

    return {
        "target_column": target,
        "task_type": task,
        "winning_algorithm": best_estimator,
        "best_config": best_config,
        "benchmark_summary": benchmark,
        "justification": justification,
        "current_stage": "flaml_benchmark_complete",
        "error": None,
    }
