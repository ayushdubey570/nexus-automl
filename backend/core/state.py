"""Shared LangGraph state for the Nexus AutoML pipeline."""

from __future__ import annotations

from typing import Any, Dict, Optional, TypedDict


class NexusState(TypedDict, total=False):
    """State passed between LangGraph nodes.

    ``total=False`` because each node only returns the keys it changed, which is
    the contract LangGraph expects for partial state updates.
    """

    # Identity & inputs
    session_id: str
    raw_file_path: str
    user_intent: str
    target_column: Optional[str]
    time_budget: float

    # Agent 1 output
    cleaned_file_path: Optional[str]
    data_metadata: Dict[str, Any]

    # Agent 2 output
    task_type: Optional[str]
    winning_algorithm: Optional[str]
    best_config: Dict[str, Any]
    benchmark_summary: Dict[str, Any]
    justification: Optional[str]

    # Agent 3 output
    generated_script_path: Optional[str]
    dashboard_code: Optional[str]

    # Pipeline bookkeeping
    current_stage: str
    error: Optional[str]
