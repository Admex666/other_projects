"""CLI entry point to generate or refresh reports and exported artifacts."""

from __future__ import annotations

import argparse
from pathlib import Path

from overcooked_optimizer.pipeline import run_pipeline


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Generate Markdown report and CSV/JSON exports from configuration."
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
        help="Directory where report and export files will be saved (default: outputs).",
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
        help="Override Monte Carlo replication count.",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=None,
        help="Override Monte Carlo random seed.",
    )
    parser.add_argument(
        "--error-rate-multiplier",
        type=float,
        default=None,
        help="Override error rate multiplier.",
    )
    parser.add_argument(
        "--disable-errors",
        action="store_true",
        help="Disable stochastic errors during simulation.",
    )
    return parser


def main() -> int:
    """Run pipeline with export enabled and display generated report paths."""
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
        export=True,
    )

    report_path = result.exported_files.get("report_md")
    print(
        f"Report generated for '{result.config.scenario.name}' "
        f"({result.analytics.best_strategy})"
    )
    if report_path is not None:
        print(f"Markdown Report: {report_path}")
    for key, path in sorted(result.exported_files.items()):
        print(f"  - {key}: {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
