#!/usr/bin/env python3
"""Standard-library self-test for rm3100_chax_bridge.py."""

import csv
import importlib.util
import json
import math
from pathlib import Path
import tempfile


SCRIPT = Path(__file__).with_name("rm3100_chax_bridge.py")
SPEC = importlib.util.spec_from_file_location("rm3100_chax_bridge", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)


def main() -> int:
    with tempfile.TemporaryDirectory(prefix="chax-rm3100-test-") as temporary:
        root = Path(temporary)
        capture_path = root / "synthetic.csv"
        sample_rate = 256.0
        with capture_path.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(["elapsed_s", "x_uT", "y_uT", "z_uT", "mag_uT"])
            for index in range(1024):
                elapsed = index / sample_rate
                x = 18.0 + 0.25 * math.sin(2.0 * math.pi * 20.0 * elapsed)
                y = -4.0 + 0.05 * math.sin(2.0 * math.pi * 7.0 * elapsed)
                z = 39.0
                magnitude = math.sqrt(x * x + y * y + z * z)
                writer.writerow([f"{elapsed:.9f}", f"{x:.9f}", f"{y:.9f}", f"{z:.9f}", f"{magnitude:.9f}"])
        capture = MODULE.load_capture(capture_path)
        evidence = root / "evidence"
        summary, updates = MODULE.create_evidence(
            capture,
            capture_path,
            evidence,
            "Synthetic self-test CSV",
            "256 Hz synthetic profile",
            "Synthetic signal; development test only",
            min_duration_s=3.5,
        )
        analysis = summary["analysis"]
        assert analysis["sample_count"] == 1024
        assert abs(analysis["effective_sample_rate_hz"] - sample_rate) < 0.01
        assert analysis["spectrum"]["dominant_axis"] == "X"
        assert abs(analysis["spectrum"]["dominant_frequency_hz"] - 20.0) < 0.01
        assert updates["Stationary baseline capture"]["status"] == "Pass"
        duration_check = analysis["checks"]["minimum_retained_duration_s"]
        assert duration_check["required"] == 3.5
        assert duration_check["pass"] is True
        too_short = MODULE.analyze_capture(capture, min_duration_s=4.5)
        rejected = MODULE.build_updates(
            too_short,
            "Synthetic self-test CSV",
            str(capture_path),
            "256 Hz synthetic profile",
            "Synthetic signal; development test only",
        )
        assert rejected["Stationary baseline capture"]["status"] == "Fail"
        assert analysis["spectral_distribution"]["window_count"] >= 2
        for filename in ("rm3100_time_series.png", "rm3100_spectrum.png", "rm3100_spectral_distribution.png"):
            assert (evidence / filename).read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
        manifest = json.loads((evidence / "manifest.json").read_text(encoding="utf-8"))
        assert manifest["schema"] == "chax-report-images-v1"
        assert len(manifest["images"]) == 3
        assert {item["path"] for item in manifest["attachments"]} == {"capture.csv", "summary.json"}
    print("rm3100_chax_bridge self-test passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
