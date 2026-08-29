#!/usr/bin/env python3
"""Watch CHAX readiness gates and perform timed RM3100 collections."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from typing import Dict, List, Mapping, NamedTuple, Optional, Sequence, Tuple
from urllib.parse import urlencode

import rm3100_chax_bridge as bridge


class CollectionMethod(NamedTuple):
    method_id: str
    prep_procedure: str
    capture_procedure: str
    mode: int
    cycle_count: int
    zero_seconds: float
    active_seconds: float
    profile: str
    observation: str
    phases: Tuple[Tuple[float, str], ...]


METHODS = (
    CollectionMethod(
        "stationary_baseline",
        "Prep stationary baseline",
        "Stationary baseline capture",
        2,
        200,
        3.0,
        15.0,
        "baseline_37hz; mode 2; cycle count 200; 3 s zeroing; 15 s retained",
        "Stationary baseline; sensor, cable, and nearby objects held fixed",
        ((0.0, "ZEROING - KEEP SETUP STILL"), (3.0, "ACTIVE - KEEP STILL FOR 15 S")),
    ),
    CollectionMethod(
        "timed_field_change",
        "Prep timed field change",
        "Timed field change capture",
        6,
        125,
        3.0,
        20.0,
        "survey_hq_243hz; mode 6; cycle count 125; 3 s zeroing; 20 s retained",
        "Timed field change; 5 s approach, 10 s hold, 5 s return",
        (
            (0.0, "ZEROING - HOLD AT START POSITION"),
            (3.0, "APPROACH - MOVE FOR 5 S"),
            (8.0, "HOLD - KEEP NEAR FOR 10 S"),
            (18.0, "RETURN - MOVE BACK FOR 5 S"),
        ),
    ),
    CollectionMethod(
        "spectral_occupancy",
        "Prep spectral occupancy",
        "Spectral occupancy capture",
        8,
        100,
        3.0,
        30.0,
        "fft_hq_302hz; mode 8; cycle count 100; 3 s zeroing; 30 s retained",
        "Spectral occupancy; setup held fixed for overlapping FFT windows",
        ((0.0, "ZEROING - KEEP SETUP STILL"), (3.0, "ACTIVE - KEEP STILL FOR 30 S")),
    ),
)
METHOD_BY_ID = {method.method_id: method for method in METHODS}


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    operation = parser.add_mutually_exclusive_group(required=True)
    operation.add_argument("--watch", action="store_true", help="Watch readiness gates until stopped")
    operation.add_argument("--stop", action="store_true", help="Request that the watcher stop")
    parser.add_argument("--viewer", default=os.environ.get("RM3100_VIEWER_PATH", ""))
    parser.add_argument("--port", default=os.environ.get("RM3100_PORT", ""))
    parser.add_argument("--replay-csv", default=os.environ.get("RM3100_REPLAY_CSV", ""))
    parser.add_argument("--viewer-arg", action="append", default=[])
    parser.add_argument("--poll-seconds", type=float, default=0.25)
    parser.add_argument("--instance-id", default=os.environ.get("CHAX_INSTANCE_ID", ""))
    parser.add_argument("--checklist", default=os.environ.get("CHAX_CHECKLIST", bridge.DEFAULT_CHECKLIST))
    parser.add_argument("--pack", default=os.environ.get("CHAX_PACK", "examples"))
    parser.add_argument("--source-name", default=os.environ.get("CHAX_SOURCE_NAME", ""))
    parser.add_argument("--base-url", default=os.environ.get("CHAX_BASE_URL", "http://127.0.0.1:8080"))
    parser.add_argument("--token", default=os.environ.get("CHAX_BEARER_TOKEN", os.environ.get("CHAX_TOKEN", "")))
    return parser.parse_args(argv)


def request_context(args: argparse.Namespace) -> Dict[str, str]:
    return {
        "base_url": args.base_url,
        "checklist": args.checklist,
        "instance_id": args.instance_id,
        "pack": args.pack,
        "source_name": args.source_name,
        "token": args.token,
    }


def list_rows(context: Mapping[str, str]) -> Dict[str, Dict[str, object]]:
    query = {
        "checklist": context["checklist"],
        "instance_id": context["instance_id"],
        "limit": "200",
    }
    if context.get("pack"):
        query["pack"] = context["pack"]
        query["checklist_dir"] = context["checklist"]
    if context.get("source_name"):
        query["source_name"] = context["source_name"]
    response = bridge.api_json(
        context["base_url"],
        "/api/v1/slugs?" + urlencode(query),
        token=context.get("token", ""),
    )
    data = response.get("data", {})
    items = data.get("items", []) if isinstance(data, dict) else data
    if not isinstance(items, list):
        raise RuntimeError("Checklist Assistant slug list did not contain data.items")
    return {str(item.get("procedure", "")): item for item in items if isinstance(item, dict)}


def patch_procedure(context: Mapping[str, str], procedure: str, payload: Mapping[str, str]) -> None:
    rows = list_rows(context)
    row = rows.get(procedure)
    if not row:
        raise RuntimeError(f"checklist instance is missing procedure: {procedure}")
    address_id = str(row.get("address_id", ""))
    if not address_id:
        raise RuntimeError(f"procedure has no address_id: {procedure}")
    bridge.api_json(
        context["base_url"],
        "/api/v1/slugs/" + address_id,
        method="PATCH",
        payload=payload,
        token=context.get("token", ""),
    )


def cue(message: str) -> None:
    print(f"{bridge.utc_now()} {message}", flush=True)
    try:
        if sys.platform == "win32":
            import winsound
            winsound.MessageBeep()
        else:
            print("\a", end="", flush=True)
    except Exception:
        pass


def viewer_command(
    viewer: Path,
    port: str,
    output_csv: Path,
    method: CollectionMethod,
    extra_args: Sequence[str],
) -> List[str]:
    if not viewer.is_file():
        raise ValueError(f"viewer not found: {viewer}")
    if not port:
        raise ValueError("RM3100_PORT or --port is required for live acquisition")
    if viewer.suffix.lower() == ".ps1":
        shell = shutil.which("pwsh") or shutil.which("powershell")
        if not shell:
            raise ValueError("PowerShell was not found for the .ps1 viewer wrapper")
        command = [shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(viewer)]
    else:
        command = [str(viewer)]
    command.extend(
        [
            "--port", port,
            "--duration", str(method.zero_seconds + method.active_seconds),
            "--zero-seconds", str(method.zero_seconds),
            "--csv", str(output_csv),
            "--mode", str(method.mode),
            "--no-plots",
        ]
    )
    command.extend(extra_args)
    return command


def load_session(evidence_root: Path, instance_id: str) -> Dict[str, object]:
    path = evidence_root / "summary.json"
    if path.is_file():
        parsed = json.loads(path.read_text(encoding="utf-8"))
        if parsed.get("schema") == bridge.SESSION_SCHEMA and isinstance(parsed.get("collections"), list):
            return parsed
    return {
        "schema": bridge.SESSION_SCHEMA,
        "instance_id": instance_id,
        "purpose": "Generic RM3100 timed magnetic field survey session",
        "interpretation_boundary": "Collection completion validates method execution and evidence, not an application-specific field limit.",
        "collections": [],
    }


def merge_collection_evidence(
    evidence_root: Path,
    collection_dir: Path,
    collection_summary: Dict[str, object],
    method: CollectionMethod,
    timing: Mapping[str, object],
) -> Tuple[Dict[str, object], int]:
    relative_dir = collection_dir.relative_to(evidence_root).as_posix()
    session = load_session(evidence_root, str(collection_summary.get("instance_id", "")))
    collection_record = {
        "run_id": collection_dir.name,
        "method_id": method.method_id,
        "preparation_procedure": method.prep_procedure,
        "capture_procedure": method.capture_procedure,
        "profile": method.profile,
        "timing": timing,
        "source": collection_summary["input"],
        "analysis": collection_summary["analysis"],
        "method_valid": all(
            bool(check.get("pass"))
            for check in collection_summary["analysis"]["checks"].values()
        ),
        "paths": {
            "collection_summary": f"{relative_dir}/summary.json",
            "capture_csv": f"{relative_dir}/capture.csv",
            "time_series_png": f"{relative_dir}/rm3100_time_series.png",
            "spectrum_png": f"{relative_dir}/rm3100_spectrum.png",
            "spectral_distribution_png": f"{relative_dir}/rm3100_spectral_distribution.png",
        },
    }
    session["updated_at"] = bridge.utc_now()
    session["collections"].append(collection_record)
    session_path = evidence_root / "summary.json"
    session_path.write_text(json.dumps(session, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    nested_manifest = json.loads((collection_dir / "manifest.json").read_text(encoding="utf-8"))
    root_manifest_path = evidence_root / "manifest.json"
    if root_manifest_path.is_file():
        root_manifest = json.loads(root_manifest_path.read_text(encoding="utf-8"))
    else:
        root_manifest = {"schema": bridge.MANIFEST_SCHEMA, "images": [], "attachments": []}
    for image in nested_manifest.get("images", []):
        copied = dict(image)
        copied["preview"] = f"{relative_dir}/{image['preview']}"
        copied["collection_id"] = method.method_id
        root_manifest["images"].append(copied)
    for attachment in nested_manifest.get("attachments", []):
        copied = dict(attachment)
        copied["path"] = f"{relative_dir}/{attachment['path']}"
        root_manifest["attachments"].append(copied)
    if not any(item.get("path") == "summary.json" for item in root_manifest["attachments"]):
        root_manifest["attachments"].append({"path": "summary.json", "kind": bridge.SESSION_SCHEMA})
    root_manifest_path.write_text(json.dumps(root_manifest, indent=2) + "\n", encoding="utf-8")
    return session, len(session["collections"])


def run_collection(
    args: argparse.Namespace,
    context: Mapping[str, str],
    checklist_root: Path,
    method: CollectionMethod,
) -> None:
    evidence_root = checklist_root / "reports" / args.instance_id / "images"
    run_token = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    collection_dir = evidence_root / "collections" / f"{method.method_id}-{run_token}"
    collection_dir.mkdir(parents=True, exist_ok=False)
    capture_path = collection_dir / "capture.csv"
    requested_at = bridge.utc_now()
    phase_records: List[Dict[str, object]] = []
    patch_procedure(
        context,
        method.capture_procedure,
        {
            "result": "QUEUED - STARTING VIEWER",
            "status": "Other",
            "comment": f"Requested {requested_at}; method {method.method_id}.",
        },
    )

    process_started_at = bridge.utc_now()
    replay_path = Path(args.replay_csv).expanduser().resolve() if args.replay_csv else None
    if replay_path:
        if not replay_path.is_file():
            raise ValueError(f"replay CSV not found: {replay_path}")
        cue(f"REPLAY {method.method_id}")
        shutil.copy2(replay_path, capture_path)
        for offset, label in method.phases:
            phase_records.append({"offset_seconds": offset, "cue": label, "timestamp": process_started_at, "replay": True})
        input_label = f"Replay CSV: {replay_path.name}"
    else:
        viewer = Path(args.viewer).expanduser().resolve() if args.viewer else Path()
        command = viewer_command(viewer, args.port, capture_path, method, args.viewer_arg)
        process = subprocess.Popen(command)
        started_monotonic = time.monotonic()
        next_phase = 0
        while process.poll() is None:
            elapsed = time.monotonic() - started_monotonic
            while next_phase < len(method.phases) and elapsed >= method.phases[next_phase][0]:
                offset, label = method.phases[next_phase]
                timestamp = bridge.utc_now()
                phase_records.append({"offset_seconds": offset, "cue": label, "timestamp": timestamp})
                cue(label)
                patch_procedure(
                    context,
                    method.capture_procedure,
                    {
                        "result": label,
                        "status": "Other",
                        "comment": f"Method {method.method_id}; phase cue {timestamp}; collection started {process_started_at}.",
                    },
                )
                next_phase += 1
            time.sleep(0.1)
        if process.returncode != 0:
            raise RuntimeError(f"RM3100 viewer exited with code {process.returncode}")
        if not capture_path.is_file():
            raise RuntimeError("RM3100 viewer completed without creating the requested CSV")
        input_label = f"Serial acquisition: {args.port}"

    capture = bridge.load_capture(capture_path)
    existing_session = load_session(evidence_root, args.instance_id)
    session_count = len(existing_session["collections"]) + 1
    completed_at = bridge.utc_now()
    timing = {
        "requested_at": requested_at,
        "process_started_at": process_started_at,
        "retained_phase_expected_at_seconds": method.zero_seconds,
        "completed_at": completed_at,
        "zero_seconds": method.zero_seconds,
        "retained_seconds_requested": method.active_seconds,
        "total_seconds_requested": method.zero_seconds + method.active_seconds,
        "phase_cues": phase_records,
    }
    collection_summary, updates = bridge.create_evidence(
        capture,
        capture_path,
        collection_dir,
        input_label,
        method.profile,
        method.observation,
        collection_procedure=method.capture_procedure,
        collection_label=method.method_id,
        session_count=session_count,
        min_duration_s=max(0.0, method.active_seconds - 0.5),
        captured_at=completed_at,
    )
    collection_summary["instance_id"] = args.instance_id
    collection_summary["collection_method"] = {
        "method_id": method.method_id,
        "preparation_procedure": method.prep_procedure,
        "capture_procedure": method.capture_procedure,
        "mode": method.mode,
        "cycle_count": method.cycle_count,
        "timing": timing,
    }
    (collection_dir / "summary.json").write_text(
        json.dumps(collection_summary, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    session, count = merge_collection_evidence(
        evidence_root,
        collection_dir,
        collection_summary,
        method,
        timing,
    )
    valid_count = sum(1 for item in session["collections"] if item.get("method_valid") is True)
    updates = bridge.build_updates(
        collection_summary["analysis"],
        input_label,
        str(capture_path.resolve()),
        method.profile,
        method.observation,
        collection_procedure=method.capture_procedure,
        collection_label=method.method_id,
        session_count=count,
        valid_count=valid_count,
    )
    bridge.update_checklist(
        args.base_url,
        args.checklist,
        args.instance_id,
        updates,
        pack=args.pack,
        source_name=args.source_name,
        token=args.token,
    )
    cue(f"COMPLETE {method.method_id}: {collection_summary['analysis']['sample_count']} samples")


def stop_file(checklist_root: Path, instance_id: str) -> Path:
    return checklist_root / "reports" / instance_id / "collection-runner.stop"


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    if not args.instance_id:
        raise ValueError("CHAX_INSTANCE_ID or --instance-id is required")
    if args.poll_seconds < 0.1:
        raise ValueError("--poll-seconds must be at least 0.1")
    checklist_root = Path(__file__).resolve().parent.parent
    context = request_context(args)
    sentinel = stop_file(checklist_root, args.instance_id)
    if args.stop:
        sentinel.parent.mkdir(parents=True, exist_ok=True)
        try:
            patch_procedure(
                context,
                "Collection runner",
                {"result": "STOP REQUESTED", "status": "Other", "comment": f"Stop requested {bridge.utc_now()}."},
            )
        except RuntimeError:
            pass
        sentinel.write_text(bridge.utc_now() + "\n", encoding="utf-8")
        print(json.dumps({"ok": True, "stop_requested": str(sentinel)}, indent=2))
        return 0

    if not args.replay_csv and (not args.viewer or not args.port):
        raise ValueError("live watch requires RM3100_VIEWER_PATH and RM3100_PORT; use RM3100_REPLAY_CSV only for replay")
    if sentinel.exists():
        sentinel.unlink()
    patch_procedure(
        context,
        "Collection runner",
        {
            "result": "WATCHING 3 READINESS GATES",
            "status": "Pass",
            "comment": f"Started {bridge.utc_now()}; poll interval {args.poll_seconds:.2f} s.",
        },
    )
    if args.replay_csv:
        patch_procedure(
            context,
            "Sensor connection",
            {"result": f"Replay: {Path(args.replay_csv).name}", "status": "Pass", "comment": str(Path(args.replay_csv).resolve())},
        )
    else:
        patch_procedure(
            context,
            "Sensor connection",
            {"result": args.port, "status": "Pass", "comment": f"Live viewer: {Path(args.viewer).resolve()}"},
        )
    cue("WATCHER READY")
    while not sentinel.exists():
        rows = list_rows(context)
        selected: Optional[CollectionMethod] = None
        for method in METHODS:
            prep = rows.get(method.prep_procedure, {})
            capture = rows.get(method.capture_procedure, {})
            if prep.get("status") == "Pass" and capture.get("status") == "Other":
                selected = method
                break
        if selected:
            try:
                run_collection(args, context, checklist_root, selected)
            except Exception as exc:
                patch_procedure(
                    context,
                    selected.capture_procedure,
                    {"result": "COLLECTION FAILED", "status": "Fail", "comment": str(exc)},
                )
                print(f"collection failed: {selected.method_id}: {exc}", file=sys.stderr, flush=True)
        else:
            time.sleep(args.poll_seconds)
    patch_procedure(
        context,
        "Collection runner",
        {"result": "STOPPED", "status": "Other", "comment": f"Stopped {bridge.utc_now()}."},
    )
    sentinel.unlink(missing_ok=True)
    cue("WATCHER STOPPED")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, RuntimeError) as exc:
        print(f"rm3100_timed_runner: {exc}", file=sys.stderr)
        raise SystemExit(2)
