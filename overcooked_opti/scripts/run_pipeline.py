"""CLI entry point to execute the full Overcooked Optimizer pipeline."""

from __future__ import annotations

import argparse
from pathlib import Path

from overcooked_optimizer.pipeline import run_pipeline


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run the Overcooked Optimizer end-to-end optimization and simulation pipeline."
    )
    parser.add_argument(
        "--config-dir",
        type=Path,
        default=Path("config"),
        help="Path to the YAML configuration directory (default: config).",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("outputs"),
        help="Directory where CSV, JSON, and Markdown outputs are written (default: outputs).",
    )
    parser.add_argument(
        "--objective",
        type=str,
        default="makespan",
        choices=["makespan", "travel_time", "idle_time", "balanced_workload", "robustness"],
        help="CP-SAT optimization objective mode (default: makespan).",
    )
    parser.add_argument(
        "--replications",
        type=int,
        default=None,
        help="Override Monte Carlo replication count from simulation.yaml.",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=None,
        help="Override Monte Carlo random seed from simulation.yaml.",
    )
    parser.add_argument(
        "--error-rate-multiplier",
        type=float,
        default=None,
        help="Override error rate multiplier from simulation.yaml.",
    )
    parser.add_argument(
        "--disable-errors",
        action="store_true",
        help="Run zero-error deterministic simulation replications.",
    )
    parser.add_argument(
        "--no-export",
        action="store_true",
        help="Skip writing output artifacts to disk.",
    )
    return parser


def main() -> int:
    """Parse CLI arguments, execute pipeline, and print a concise summary."""
    args = _build_parser().parse_args()
    enable_errors = False if args.disable_errors else None

    result = run_pipeline(
        config_directory=args.config_dir,
        output_directory=args.output_dir,
        objective_mode=args.objective,
        replications=args.replications,
        seed=args.seed,
        error_rate_multiplier=args.error_rate_multiplier,
        enable_errors=enable_errors,
        export=not args.no_export,
    )

    best_name = result.analytics.best_strategy
    best_kpi = result.analytics.get_strategy(best_name)

    print(f"Scenario: {result.config.scenario.name} ({result.config.scenario.id})")
    print(f"Config Hash: {result.config.config_hash}")
    print(
        f"Critical Path (DAG): {result.critical_path.duration:.2f}s | "
        f"Optimized Makespan: {result.optimized_schedule.makespan:.2f}s "
        f"({result.optimized_schedule.solver_status})"
    )
    print(f"Recommended Strategy: {best_name}")
    if best_kpi is not None:
        print(
            f"Simulation ({best_kpi.replications} reps, "
            f"seed={result.simulation_results.base_seed}): "
            f"mean_score={best_kpi.mean_score:.2f}, "
            f"mean_makespan={best_kpi.mean_makespan:.2f}s, "
            f"completion_prob={best_kpi.risk.completion_probability:.1%}"
        )
    print(f"Primary Bottleneck: {result.bottlenecks.primary_bottleneck_station or 'none'}")
    print(f"Generated Visualizations: {', '.join(sorted(result.visualizations.keys()))}")

    if result.exported_files:
        print("Exported Files:")
        for key, path in sorted(result.exported_files.items()):
            print(f"  - {key}: {path}")
    else:
        print("Exported Files: skipped (--no-export)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
