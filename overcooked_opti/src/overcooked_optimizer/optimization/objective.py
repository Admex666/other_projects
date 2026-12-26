"""Optimization objective modes, weights, and normalized CP-SAT integer objective builder."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from ortools.sat.python import cp_model
from pydantic import BaseModel, Field


class ObjectiveMode(StrEnum):
    """Supported optimization objective modes for CP-SAT scheduling."""

    MAKESPAN = "makespan"
    TRAVEL_TIME = "travel_time"
    IDLE_TIME = "idle_time"
    BALANCED_WORKLOAD = "balanced_workload"
    ROBUSTNESS = "robustness"


class ObjectiveWeights(BaseModel):
    """Configurable weights for multi-objective / robustness optimization (Mode E)."""

    makespan: float = Field(default=1.0, ge=0.0)
    travel_time: float = Field(default=0.4, ge=0.0)
    idle_time: float = Field(default=0.3, ge=0.0)
    risk_penalty: float = Field(default=0.5, ge=0.0)
    workload_imbalance: float = Field(default=0.0, ge=0.0)


@dataclass(frozen=True)
class ObjectiveScales:
    """Reference normalization scales (in integer milliseconds) for each objective term."""

    makespan_ms: int = 60_000
    travel_ms: int = 20_000
    idle_ms: int = 120_000
    risk_ms: int = 60_000
    imbalance_ms: int = 60_000


@dataclass(frozen=True)
class ObjectiveMetricVars:
    """CP-SAT integer decision variables representing schedule objective components."""

    makespan_ms: cp_model.IntVar
    total_travel_ms: cp_model.IntVar
    total_idle_ms: cp_model.IntVar
    workload_imbalance_ms: cp_model.IntVar
    risk_penalty_ms: cp_model.IntVar


def normalize_objective_mode(mode: ObjectiveMode | str) -> ObjectiveMode:
    """Convert string or ObjectiveMode into a validated ObjectiveMode enum value."""
    if isinstance(mode, ObjectiveMode):
        return mode
    try:
        return ObjectiveMode(mode.lower())
    except ValueError as exc:
        valid = ", ".join(m.value for m in ObjectiveMode)
        raise ValueError(f"Unknown objective_mode '{mode}'. Expected one of: {valid}.") from exc


def _normalized_coeff(weight: float, scale_ms: int, numerator_base: int) -> int:
    """Compute a positive integer CP-SAT coefficient for a normalized objective component."""
    if weight <= 0.0:
        return 0
    denom = max(1, scale_ms)
    return max(1, int(round(weight * numerator_base / denom)))


def build_cp_sat_objective(
    model: cp_model.CpModel,
    mode: ObjectiveMode | str,
    vars_bundle: ObjectiveMetricVars,
    scales: ObjectiveScales | None = None,
    weights: ObjectiveWeights | None = None,
) -> dict[str, int]:
    """Attach the selected normalized integer objective to a CP-SAT model.

    Returns the mapping of active metric names to their integer coefficients.
    """
    resolved_mode = normalize_objective_mode(mode)
    ref_scales = scales or ObjectiveScales()
    ref_weights = weights or ObjectiveWeights()

    max_scale = max(
        ref_scales.makespan_ms,
        ref_scales.travel_ms,
        ref_scales.idle_ms,
        ref_scales.risk_ms,
        ref_scales.imbalance_ms,
        1,
    )
    numerator_base = max(1_000_000, max_scale * 100)

    coeffs: dict[str, int] = {}
    terms: list[cp_model.LinearExpr] = []

    if resolved_mode == ObjectiveMode.MAKESPAN:
        coeffs["makespan_ms"] = 1000
        coeffs["total_travel_ms"] = 1
        terms.append(1000 * vars_bundle.makespan_ms)
        terms.append(1 * vars_bundle.total_travel_ms)

    elif resolved_mode == ObjectiveMode.TRAVEL_TIME:
        coeffs["total_travel_ms"] = 1000
        coeffs["makespan_ms"] = 1
        terms.append(1000 * vars_bundle.total_travel_ms)
        terms.append(1 * vars_bundle.makespan_ms)

    elif resolved_mode == ObjectiveMode.IDLE_TIME:
        coeffs["total_idle_ms"] = 1000
        coeffs["total_travel_ms"] = 10
        terms.append(1000 * vars_bundle.total_idle_ms)
        terms.append(10 * vars_bundle.total_travel_ms)

    elif resolved_mode == ObjectiveMode.BALANCED_WORKLOAD:
        coeffs["workload_imbalance_ms"] = 1000
        coeffs["makespan_ms"] = 10
        coeffs["total_travel_ms"] = 1
        terms.append(1000 * vars_bundle.workload_imbalance_ms)
        terms.append(10 * vars_bundle.makespan_ms)
        terms.append(1 * vars_bundle.total_travel_ms)

    elif resolved_mode == ObjectiveMode.ROBUSTNESS:
        c_make = _normalized_coeff(ref_weights.makespan, ref_scales.makespan_ms, numerator_base)
        c_trav = _normalized_coeff(ref_weights.travel_time, ref_scales.travel_ms, numerator_base)
        c_idle = _normalized_coeff(ref_weights.idle_time, ref_scales.idle_ms, numerator_base)
        c_risk = _normalized_coeff(ref_weights.risk_penalty, ref_scales.risk_ms, numerator_base)
        c_imb = _normalized_coeff(
            ref_weights.workload_imbalance, ref_scales.imbalance_ms, numerator_base
        )

        if c_make > 0:
            coeffs["makespan_ms"] = c_make
            terms.append(c_make * vars_bundle.makespan_ms)
        if c_trav > 0:
            coeffs["total_travel_ms"] = c_trav
            terms.append(c_trav * vars_bundle.total_travel_ms)
        if c_idle > 0:
            coeffs["total_idle_ms"] = c_idle
            terms.append(c_idle * vars_bundle.total_idle_ms)
        if c_risk > 0:
            coeffs["risk_penalty_ms"] = c_risk
            terms.append(c_risk * vars_bundle.risk_penalty_ms)
        if c_imb > 0:
            coeffs["workload_imbalance_ms"] = c_imb
            terms.append(c_imb * vars_bundle.workload_imbalance_ms)

    if not terms:
        coeffs["makespan_ms"] = 1
        terms.append(vars_bundle.makespan_ms)

    model.minimize(sum(terms))
    return coeffs
