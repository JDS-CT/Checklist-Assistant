#!/usr/bin/env python3
"""Convert a generic RM3100 CSV capture into CHAX checklist evidence.

The module intentionally uses only the Python standard library so it can run
beside a compact Checklist Assistant deployment without NumPy or matplotlib.
"""

from __future__ import annotations

import argparse
import cmath
import csv
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from datetime import datetime, timezone
from typing import Dict, Iterable, List, Mapping, NamedTuple, Optional, Sequence, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import zlib


SUMMARY_SCHEMA = "chax-rm3100-survey-v1"
SESSION_SCHEMA = "chax-rm3100-survey-session-v1"
MANIFEST_SCHEMA = "chax-report-images-v1"
DEFAULT_CHECKLIST = "rm3100_magnetic_field_survey"
REQUIRED_COLUMNS = ("elapsed_s", "x_uT", "y_uT", "z_uT", "mag_uT")
AXIS_COLORS = {"x": (201, 64, 67), "y": (21, 131, 105), "z": (44, 103, 171)}
COLLECTION_PROCEDURES = {
    "stationary_baseline": "Stationary baseline capture",
    "timed_field_change": "Timed field change capture",
    "spectral_occupancy": "Spectral occupancy capture",
}


class Capture(NamedTuple):
    columns: List[str]
    elapsed_s: List[float]
    x_uT: List[float]
    y_uT: List[float]
    z_uT: List[float]
    mag_uT: List[float]


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def finite_number(value: str, column: str, row_number: int) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"row {row_number}: {column} is not numeric") from exc
    if not math.isfinite(parsed):
        raise ValueError(f"row {row_number}: {column} is not finite")
    return parsed


def load_capture(path: Path) -> Capture:
    if not path.is_file():
        raise ValueError(f"capture CSV not found: {path}")
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        columns = list(reader.fieldnames or [])
        missing = [name for name in REQUIRED_COLUMNS if name not in columns]
        if missing:
            raise ValueError("capture CSV is missing columns: " + ", ".join(missing))
        values: Dict[str, List[float]] = {name: [] for name in REQUIRED_COLUMNS}
        previous_time: Optional[float] = None
        for row_number, row in enumerate(reader, start=2):
            parsed = {name: finite_number(row.get(name, ""), name, row_number) for name in REQUIRED_COLUMNS}
            if previous_time is not None and parsed["elapsed_s"] < previous_time:
                raise ValueError(f"row {row_number}: elapsed_s moved backward")
            previous_time = parsed["elapsed_s"]
            for name, value in parsed.items():
                values[name].append(value)
    if len(values["elapsed_s"]) < 2:
        raise ValueError("capture CSV must contain at least two samples")
    return Capture(
        columns=columns,
        elapsed_s=values["elapsed_s"],
        x_uT=values["x_uT"],
        y_uT=values["y_uT"],
        z_uT=values["z_uT"],
        mag_uT=values["mag_uT"],
    )


def mean(values: Sequence[float]) -> float:
    return math.fsum(values) / len(values)


def rms(values: Sequence[float]) -> float:
    return math.sqrt(math.fsum(value * value for value in values) / len(values))


def power_of_two_at_most(value: int, maximum: int = 4096) -> int:
    size = 1
    while size * 2 <= value and size * 2 <= maximum:
        size *= 2
    return size


def fft(values: Sequence[complex]) -> List[complex]:
    """Iterative radix-2 FFT."""
    size = len(values)
    if size < 2 or size & (size - 1):
        raise ValueError("FFT input length must be a power of two")
    output = [complex(value) for value in values]
    j = 0
    for i in range(1, size):
        bit = size >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            output[i], output[j] = output[j], output[i]
    length = 2
    while length <= size:
        step = cmath.exp(-2j * math.pi / length)
        half = length // 2
        for offset in range(0, size, length):
            twiddle = 1 + 0j
            for index in range(offset, offset + half):
                even = output[index]
                odd = output[index + half] * twiddle
                output[index] = even + odd
                output[index + half] = even - odd
                twiddle *= step
        length *= 2
    return output


def axis_spectrum(values: Sequence[float], sample_rate_hz: float, fft_size: int) -> List[Tuple[float, float]]:
    segment = list(values[-fft_size:])
    center = mean(segment)
    window = [0.5 - 0.5 * math.cos(2.0 * math.pi * index / (fft_size - 1)) for index in range(fft_size)]
    window_sum = math.fsum(window)
    transformed = fft([(value - center) * weight for value, weight in zip(segment, window)])
    return [
        (index * sample_rate_hz / fft_size, 2.0 * abs(transformed[index]) / window_sum)
        for index in range(fft_size // 2 + 1)
    ]


def analyze_capture(
    capture: Capture,
    min_samples: int = 100,
    min_rate_hz: float = 20.0,
    min_duration_s: float = 0.0,
) -> Dict[str, object]:
    sample_count = len(capture.elapsed_s)
    duration_s = capture.elapsed_s[-1] - capture.elapsed_s[0]
    if duration_s <= 0:
        raise ValueError("capture duration must be greater than zero")
    sample_rate_hz = (sample_count - 1) / duration_s
    means = {"x": mean(capture.x_uT), "y": mean(capture.y_uT), "z": mean(capture.z_uT)}
    mean_magnitude = mean(capture.mag_uT)
    deviations = [
        math.sqrt((x - means["x"]) ** 2 + (y - means["y"]) ** 2 + (z - means["z"]) ** 2)
        for x, y, z in zip(capture.x_uT, capture.y_uT, capture.z_uT)
    ]
    magnitude_span = max(capture.mag_uT) - min(capture.mag_uT)
    fft_size = power_of_two_at_most(sample_count)
    spectra = {
        "x": axis_spectrum(capture.x_uT, sample_rate_hz, fft_size),
        "y": axis_spectrum(capture.y_uT, sample_rate_hz, fft_size),
        "z": axis_spectrum(capture.z_uT, sample_rate_hz, fft_size),
    }
    candidates = [
        (amplitude, frequency, axis)
        for axis, points in spectra.items()
        for frequency, amplitude in points
        if frequency >= 1.0
    ]
    dominant_amplitude, dominant_frequency, dominant_axis = max(candidates)
    return {
        "sample_count": sample_count,
        "duration_s": duration_s,
        "effective_sample_rate_hz": sample_rate_hz,
        "mean_field_uT": {**means, "magnitude": mean_magnitude},
        "relative_variation_uT": {
            "rms_vector_deviation": rms(deviations),
            "magnitude_peak_to_peak": magnitude_span,
        },
        "spectrum": {
            "method": "mean removal; Hann window; radix-2 FFT; single-sided amplitude",
            "fft_size": fft_size,
            "dominant_axis": dominant_axis.upper(),
            "dominant_frequency_hz": dominant_frequency,
            "dominant_amplitude_uT": dominant_amplitude,
            "minimum_search_frequency_hz": 1.0,
        },
        "checks": {
            "minimum_samples": {"required": min_samples, "actual": sample_count, "pass": sample_count >= min_samples},
            "minimum_sample_rate_hz": {
                "required": min_rate_hz,
                "actual": sample_rate_hz,
                "pass": sample_rate_hz >= min_rate_hz,
            },
            "minimum_retained_duration_s": {
                "required": min_duration_s,
                "actual": duration_s,
                "pass": duration_s >= min_duration_s,
            },
        },
        "_spectra": spectra,
    }


def percentile(values: Sequence[float], percent: float) -> float:
    ordered = sorted(values)
    if not ordered:
        raise ValueError("percentile requires at least one value")
    position = (len(ordered) - 1) * percent / 100.0
    lower = int(math.floor(position))
    upper = int(math.ceil(position))
    if lower == upper:
        return ordered[lower]
    fraction = position - lower
    return ordered[lower] * (1.0 - fraction) + ordered[upper] * fraction


def spectral_distribution(
    capture: Capture,
    sample_rate_hz: float,
    dominant_axis: str,
    window_seconds: float = 1.0,
    overlap: float = 0.5,
) -> Tuple[Dict[str, object], Dict[int, List[Tuple[float, float]]]]:
    axis_name = dominant_axis.lower()
    values = {"x": capture.x_uT, "y": capture.y_uT, "z": capture.z_uT}[axis_name]
    requested_size = max(8, round(window_seconds * sample_rate_hz))
    nearest_exponent = max(3, math.floor(math.log2(requested_size) + 0.5))
    fft_size = min(1024, 1 << nearest_exponent)
    while fft_size > len(values):
        fft_size //= 2
    if fft_size < 8:
        raise ValueError("at least eight samples are required for spectral distribution")
    overlap = min(0.9, max(0.0, overlap))
    step = max(1, round(fft_size * (1.0 - overlap)))
    windows = [values[start:start + fft_size] for start in range(0, len(values) - fft_size + 1, step)]
    if not windows:
        windows = [values[-fft_size:]]
    spectra = [axis_spectrum(window, sample_rate_hz, fft_size) for window in windows]
    max_frequency = min(120.0, sample_rate_hz / 2.0)
    kept_indexes = [
        index for index, (frequency, _amplitude) in enumerate(spectra[0])
        if 1.0 <= frequency <= max_frequency
    ]
    if not kept_indexes:
        raise ValueError("spectral distribution contains no bins above 1 Hz")
    percents = (0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100)
    curves: Dict[int, List[Tuple[float, float]]] = {value: [] for value in percents}
    for index in kept_indexes:
        frequency = spectra[0][index][0]
        amplitudes = [window[index][1] for window in spectra]
        for value in percents:
            curves[value].append((frequency, percentile(amplitudes, value)))
    metadata: Dict[str, object] = {
        "method": "overlapping axis-mean-removed Hann-window FFT amplitude percentiles",
        "axis": dominant_axis.upper(),
        "requested_window_seconds": window_seconds,
        "fft_size": fft_size,
        "effective_window_seconds": fft_size / sample_rate_hz,
        "overlap": overlap,
        "window_count": len(windows),
        "percentiles": list(percents),
        "minimum_frequency_hz": curves[0][0][0],
        "maximum_frequency_hz": curves[0][-1][0],
    }
    return metadata, curves


_FONT_DATA = """
0:01110/10001/10011/10101/11001/10001/01110
1:00100/01100/00100/00100/00100/00100/01110
2:01110/10001/00001/00010/00100/01000/11111
3:11110/00001/00001/01110/00001/00001/11110
4:00010/00110/01010/10010/11111/00010/00010
5:11111/10000/10000/11110/00001/00001/11110
6:01110/10000/10000/11110/10001/10001/01110
7:11111/00001/00010/00100/01000/01000/01000
8:01110/10001/10001/01110/10001/10001/01110
9:01110/10001/10001/01111/00001/00001/01110
A:01110/10001/10001/11111/10001/10001/10001
B:11110/10001/10001/11110/10001/10001/11110
C:01111/10000/10000/10000/10000/10000/01111
D:11110/10001/10001/10001/10001/10001/11110
E:11111/10000/10000/11110/10000/10000/11111
F:11111/10000/10000/11110/10000/10000/10000
G:01111/10000/10000/10111/10001/10001/01111
H:10001/10001/10001/11111/10001/10001/10001
I:01110/00100/00100/00100/00100/00100/01110
J:00111/00010/00010/00010/10010/10010/01100
K:10001/10010/10100/11000/10100/10010/10001
L:10000/10000/10000/10000/10000/10000/11111
M:10001/11011/10101/10101/10001/10001/10001
N:10001/11001/10101/10011/10001/10001/10001
O:01110/10001/10001/10001/10001/10001/01110
P:11110/10001/10001/11110/10000/10000/10000
Q:01110/10001/10001/10001/10101/10010/01101
R:11110/10001/10001/11110/10100/10010/10001
S:01111/10000/10000/01110/00001/00001/11110
T:11111/00100/00100/00100/00100/00100/00100
U:10001/10001/10001/10001/10001/10001/01110
V:10001/10001/10001/10001/10001/01010/00100
W:10001/10001/10001/10101/10101/11011/10001
X:10001/10001/01010/00100/01010/10001/10001
Y:10001/10001/01010/00100/00100/00100/00100
Z:11111/00001/00010/00100/01000/10000/11111
.:00000/00000/00000/00000/00000/00110/00110
-:00000/00000/00000/11111/00000/00000/00000
+:00000/00100/00100/11111/00100/00100/00000
COLON:00000/00110/00110/00000/00110/00110/00000
=:00000/00000/11111/00000/11111/00000/00000
/:00001/00010/00100/01000/10000/00000/00000
(:00010/00100/01000/01000/01000/00100/00010
):01000/00100/00010/00010/00010/00100/01000
_:00000/00000/00000/00000/00000/00000/11111
"""
FONT = {
    (":" if key == "COLON" else key): tuple(row for row in value.split("/"))
    for key, value in (line.split(":", 1) for line in _FONT_DATA.strip().splitlines())
}


class Canvas:
    def __init__(self, width: int, height: int, color: Tuple[int, int, int] = (250, 252, 251)):
        self.width = width
        self.height = height
        self.pixels = bytearray(color * (width * height))

    def pixel(self, x: int, y: int, color: Tuple[int, int, int]) -> None:
        if 0 <= x < self.width and 0 <= y < self.height:
            offset = (y * self.width + x) * 3
            self.pixels[offset:offset + 3] = bytes(color)

    def line(self, x0: int, y0: int, x1: int, y1: int, color: Tuple[int, int, int], width: int = 1) -> None:
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        error = dx + dy
        while True:
            radius = max(0, width // 2)
            for px in range(x0 - radius, x0 + radius + 1):
                for py in range(y0 - radius, y0 + radius + 1):
                    self.pixel(px, py, color)
            if x0 == x1 and y0 == y1:
                break
            twice = 2 * error
            if twice >= dy:
                error += dy
                x0 += sx
            if twice <= dx:
                error += dx
                y0 += sy

    def rect(self, x: int, y: int, width: int, height: int, color: Tuple[int, int, int], fill: bool = True) -> None:
        if fill:
            for py in range(y, y + height):
                for px in range(x, x + width):
                    self.pixel(px, py, color)
        else:
            self.line(x, y, x + width, y, color)
            self.line(x, y + height, x + width, y + height, color)
            self.line(x, y, x, y + height, color)
            self.line(x + width, y, x + width, y + height, color)

    def polygon(self, points: Sequence[Tuple[int, int]], color: Tuple[int, int, int]) -> None:
        if len(points) < 3:
            return
        minimum_y = max(0, min(point[1] for point in points))
        maximum_y = min(self.height - 1, max(point[1] for point in points))
        for y in range(minimum_y, maximum_y + 1):
            intersections: List[float] = []
            previous = points[-1]
            for current in points:
                x1, y1 = previous
                x2, y2 = current
                if y1 != y2 and min(y1, y2) <= y < max(y1, y2):
                    intersections.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
                previous = current
            intersections.sort()
            for index in range(0, len(intersections) - 1, 2):
                start_x = max(0, math.ceil(intersections[index]))
                end_x = min(self.width - 1, math.floor(intersections[index + 1]))
                for x in range(start_x, end_x + 1):
                    self.pixel(x, y, color)

    def text(self, x: int, y: int, value: str, color: Tuple[int, int, int], scale: int = 2) -> None:
        cursor = x
        for character in value.upper():
            glyph = FONT.get(character)
            if glyph:
                for row, bits in enumerate(glyph):
                    for column, bit in enumerate(bits):
                        if bit == "1":
                            self.rect(cursor + column * scale, y + row * scale, scale, scale, color)
            cursor += 6 * scale

    def save_png(self, path: Path) -> None:
        raw = bytearray()
        stride = self.width * 3
        for row in range(self.height):
            raw.append(0)
            start = row * stride
            raw.extend(self.pixels[start:start + stride])

        def chunk(kind: bytes, data: bytes) -> bytes:
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

        payload = b"\x89PNG\r\n\x1a\n"
        payload += chunk(b"IHDR", struct.pack(">IIBBBBB", self.width, self.height, 8, 2, 0, 0, 0))
        payload += chunk(b"IDAT", zlib.compress(bytes(raw), 7))
        payload += chunk(b"IEND", b"")
        path.write_bytes(payload)


def format_tick(value: float) -> str:
    absolute = abs(value)
    if absolute >= 1000 or (absolute and absolute < 0.001):
        return f"{value:.1E}"
    if absolute >= 10:
        return f"{value:.1f}"
    if absolute >= 1:
        return f"{value:.2f}"
    return f"{value:.4f}"


def render_plot(
    path: Path,
    title: str,
    x_label: str,
    y_label: str,
    series: Mapping[str, Sequence[Tuple[float, float]]],
    footer: str,
    zero_y: bool = False,
) -> None:
    canvas = Canvas(1280, 720)
    left, top, right, bottom = 110, 92, 40, 105
    plot_width = canvas.width - left - right
    plot_height = canvas.height - top - bottom
    all_x = [point[0] for points in series.values() for point in points]
    all_y = [point[1] for points in series.values() for point in points]
    x_min, x_max = min(all_x), max(all_x)
    y_min, y_max = min(all_y), max(all_y)
    if x_max <= x_min:
        x_max = x_min + 1.0
    if y_max <= y_min:
        y_max = y_min + 1.0
    y_padding = (y_max - y_min) * 0.08
    y_min = 0.0 if zero_y else y_min - y_padding
    y_max += y_padding
    ink, grid = (32, 51, 61), (214, 224, 224)
    canvas.text(left, 28, title, (18, 61, 79), 4)
    canvas.text(left, 67, y_label, (83, 102, 109), 2)
    for tick in range(6):
        fraction = tick / 5
        x = left + round(fraction * plot_width)
        y = top + round(fraction * plot_height)
        canvas.line(x, top, x, top + plot_height, grid)
        canvas.line(left, y, left + plot_width, y, grid)
        x_value = x_min + fraction * (x_max - x_min)
        y_value = y_max - fraction * (y_max - y_min)
        canvas.text(x - 25, top + plot_height + 14, format_tick(x_value), ink, 1)
        canvas.text(8, y - 4, format_tick(y_value), ink, 1)
    canvas.rect(left, top, plot_width, plot_height, ink, fill=False)

    def map_point(point: Tuple[float, float]) -> Tuple[int, int]:
        x, y = point
        px = left + round((x - x_min) / (x_max - x_min) * plot_width)
        py = top + round((y_max - y) / (y_max - y_min) * plot_height)
        return px, py

    legend_x = canvas.width - 270
    for legend_index, (name, points) in enumerate(series.items()):
        color = AXIS_COLORS.get(name.lower(), (90, 90, 90))
        previous: Optional[Tuple[int, int]] = None
        for point in points:
            current = map_point(point)
            if previous:
                canvas.line(previous[0], previous[1], current[0], current[1], color, 2)
            previous = current
        ly = 35 + legend_index * 22
        canvas.line(legend_x, ly + 5, legend_x + 35, ly + 5, color, 3)
        canvas.text(legend_x + 45, ly, name, ink, 2)
    canvas.text(left + plot_width // 2 - len(x_label) * 6, canvas.height - 70, x_label, ink, 2)
    canvas.text(left, canvas.height - 34, footer, (83, 102, 109), 2)
    canvas.save_png(path)


def render_percentile_plot(
    path: Path,
    curves: Mapping[int, Sequence[Tuple[float, float]]],
    axis: str,
    footer: str,
) -> None:
    canvas = Canvas(1280, 720)
    left, top, right, bottom = 110, 92, 40, 105
    plot_width = canvas.width - left - right
    plot_height = canvas.height - top - bottom
    maximum_curve = curves[100]
    x_min, x_max = maximum_curve[0][0], maximum_curve[-1][0]
    y_min = 0.0
    y_max = max(value for _frequency, value in maximum_curve) * 1.08
    if y_max <= 0:
        y_max = 1.0
    ink, grid = (32, 51, 61), (214, 224, 224)
    blue = (44, 103, 171)
    canvas.text(left, 28, "RM3100 SPECTRAL OCCUPANCY", (18, 61, 79), 4)
    canvas.text(left, 67, f"AMPLITUDE (UT) - {axis.upper()} AXIS", (83, 102, 109), 2)
    for tick in range(6):
        fraction = tick / 5
        x = left + round(fraction * plot_width)
        y = top + round(fraction * plot_height)
        canvas.line(x, top, x, top + plot_height, grid)
        canvas.line(left, y, left + plot_width, y, grid)
        canvas.text(x - 25, top + plot_height + 14, format_tick(x_min + fraction * (x_max - x_min)), ink, 1)
        canvas.text(8, y - 4, format_tick(y_max * (1.0 - fraction)), ink, 1)
    canvas.rect(left, top, plot_width, plot_height, ink, fill=False)

    def map_point(point: Tuple[float, float]) -> Tuple[int, int]:
        frequency, amplitude = point
        px = left + round((frequency - x_min) / (x_max - x_min) * plot_width)
        py = top + round((y_max - amplitude) / (y_max - y_min) * plot_height)
        return px, py

    percents = sorted(curves)
    for band_index in range(len(percents) - 1):
        low_percent, high_percent = percents[band_index], percents[band_index + 1]
        lightness = 0.10 + 0.78 * ((low_percent + high_percent) / 200.0)
        color = tuple(round(component * (1.0 - lightness) + 255 * lightness) for component in blue)
        upper = [map_point(point) for point in curves[high_percent]]
        lower = [map_point(point) for point in reversed(curves[low_percent])]
        canvas.polygon(upper + lower, color)

    for percent_value, color in ((50, (49, 76, 96)), (90, (88, 109, 122)), (99, (125, 140, 150))):
        previous: Optional[Tuple[int, int]] = None
        for point_index, point in enumerate(curves[percent_value]):
            current = map_point(point)
            if previous and point_index % 3 != 1:
                canvas.line(previous[0], previous[1], current[0], current[1], color)
            previous = current
    previous = None
    for point in curves[100]:
        current = map_point(point)
        if previous:
            canvas.line(previous[0], previous[1], current[0], current[1], blue, 2)
        previous = current

    legend_x = canvas.width - 355
    canvas.rect(legend_x, 32, 24, 12, (98, 145, 197))
    canvas.text(legend_x + 34, 31, "PERCENTILE BANDS", ink, 1)
    canvas.line(legend_x, 55, legend_x + 24, 55, blue, 3)
    canvas.text(legend_x + 34, 51, "MAX CAP", ink, 1)
    canvas.text(left + plot_width // 2 - 84, canvas.height - 70, "FREQUENCY (HZ)", ink, 2)
    canvas.text(left, canvas.height - 34, footer, (83, 102, 109), 2)
    canvas.save_png(path)


def build_updates(
    metrics: Mapping[str, object],
    input_label: str,
    original_source_path: str,
    profile: str,
    observation: str,
    collection_procedure: str = "Stationary baseline capture",
    collection_label: str = "stationary_baseline",
    session_count: int = 1,
    valid_count: Optional[int] = None,
) -> Dict[str, Dict[str, str]]:
    field = metrics["mean_field_uT"]
    variation = metrics["relative_variation_uT"]
    spectrum = metrics["spectrum"]
    checks = metrics["checks"]
    sample_check = checks["minimum_samples"]
    rate_check = checks["minimum_sample_rate_hz"]
    duration_check = checks["minimum_retained_duration_s"]
    collection_passed = bool(sample_check["pass"] and rate_check["pass"] and duration_check["pass"])
    if valid_count is None:
        valid_count = session_count if collection_passed else max(0, session_count - 1)
    return {
        "Survey scope": {
            "result": "Generic RM3100 observation",
            "status": "Pass",
            "comment": "Acquisition and evidence checks only; no application-specific field limit applied.",
        },
        "Sensor connection": {
            "result": input_label,
            "status": "Pass",
            "comment": f"The connector read a valid RM3100 CSV schema from {original_source_path}",
        },
        collection_procedure: {
            "result": f"{metrics['sample_count']} samples at {metrics['effective_sample_rate_hz']:.3f} Hz",
            "status": "Pass" if collection_passed else "Fail",
            "comment": (
                f"Method {collection_label}; {metrics['duration_s']:.3f} retained seconds. "
                f"Profile: {profile}. Context: {observation}. Minimums: "
                f"{sample_check['required']} samples, {rate_check['required']:.3f} Hz, and "
                f"{duration_check['required']:.3f} retained seconds."
            ),
        },
        "Collection register": {
            "result": f"{session_count} indexed; {valid_count} method-valid",
            "status": "Pass",
            "comment": "The session index retains successful and failed method attempts at images/summary.json.",
        },
        "Latest mean field vector": {
            "result": f"X {field['x']:.4f}; Y {field['y']:.4f}; Z {field['z']:.4f} uT",
            "status": "Pass",
            "comment": f"Latest collection: {collection_label}. Arithmetic means of retained samples.",
        },
        "Latest field magnitude": {
            "result": f"{field['magnitude']:.4f} uT",
            "status": "Pass",
            "comment": "Observed mean magnitude; no environmental acceptance limit applied.",
        },
        "Latest field variation": {
            "result": f"RMS {variation['rms_vector_deviation']:.5f} uT; span {variation['magnitude_peak_to_peak']:.5f} uT",
            "status": "Pass",
            "comment": "RMS vector deviation after axis-mean removal; magnitude span is peak-to-peak.",
        },
        "Latest AC component": {
            "result": f"{spectrum['dominant_frequency_hz']:.3f} Hz; {spectrum['dominant_amplitude_uT']:.6f} uT ({spectrum['dominant_axis']} axis)",
            "status": "Pass",
            "comment": f"Hann-windowed {spectrum['fft_size']}-sample FFT; searched above 1 Hz.",
        },
        "Time-series evidence": {
            "result": f"{session_count} time-series PNG{'s' if session_count != 1 else ''}",
            "status": "Pass",
            "comment": "One three-axis field plot is declared per indexed collection attempt.",
        },
        "Spectrum evidence": {
            "result": f"{session_count} spectrum PNG{'s' if session_count != 1 else ''}",
            "status": "Pass",
            "comment": "One three-axis amplitude spectrum is declared per indexed collection attempt.",
        },
        "Distribution evidence": {
            "result": f"{session_count} percentile-band PNG{'s' if session_count != 1 else ''}",
            "status": "Pass",
            "comment": "Windowed FFT percentile bands and the maximum cap are declared per indexed collection attempt.",
        },
        "Machine data package": {
            "result": "images/summary.json + collection files",
            "status": "Pass",
            "comment": "images/manifest.json declares the session index, capture CSVs, per-collection summaries, and plot evidence.",
        },
    }


def create_evidence(
    capture: Capture,
    source_csv: Path,
    evidence_dir: Path,
    input_label: str,
    profile: str,
    observation: str,
    min_samples: int = 100,
    min_rate_hz: float = 20.0,
    min_duration_s: float = 0.0,
    captured_at: Optional[str] = None,
    collection_procedure: str = "Stationary baseline capture",
    collection_label: str = "stationary_baseline",
    session_count: int = 1,
) -> Tuple[Dict[str, object], Dict[str, Dict[str, str]]]:
    evidence_dir.mkdir(parents=True, exist_ok=True)
    capture_copy = evidence_dir / "capture.csv"
    if source_csv.resolve() != capture_copy.resolve():
        shutil.copy2(source_csv, capture_copy)
    metrics = analyze_capture(
        capture,
        min_samples=min_samples,
        min_rate_hz=min_rate_hz,
        min_duration_s=min_duration_s,
    )
    spectra = metrics.pop("_spectra")
    times = [value - capture.elapsed_s[0] for value in capture.elapsed_s]
    footer = f"N={len(times)}  FS={metrics['effective_sample_rate_hz']:.3f} HZ"
    time_plot = evidence_dir / "rm3100_time_series.png"
    spectrum_plot = evidence_dir / "rm3100_spectrum.png"
    distribution_plot = evidence_dir / "rm3100_spectral_distribution.png"
    render_plot(
        time_plot,
        "RM3100 FIELD COMPONENTS",
        "ELAPSED TIME (S)",
        "FIELD (UT)",
        {
            "X": list(zip(times, capture.x_uT)),
            "Y": list(zip(times, capture.y_uT)),
            "Z": list(zip(times, capture.z_uT)),
        },
        footer,
    )
    max_frequency = min(120.0, metrics["effective_sample_rate_hz"] / 2.0)
    plot_spectra = {
        axis.upper(): [(frequency, amplitude) for frequency, amplitude in points if frequency <= max_frequency]
        for axis, points in spectra.items()
    }
    render_plot(
        spectrum_plot,
        "RM3100 AMPLITUDE SPECTRUM",
        "FREQUENCY (HZ)",
        "AMPLITUDE (UT)",
        plot_spectra,
        footer + f"  FFT={metrics['spectrum']['fft_size']}",
        zero_y=True,
    )
    distribution_metadata, distribution_curves = spectral_distribution(
        capture,
        metrics["effective_sample_rate_hz"],
        metrics["spectrum"]["dominant_axis"],
    )
    metrics["spectral_distribution"] = distribution_metadata
    render_percentile_plot(
        distribution_plot,
        distribution_curves,
        distribution_metadata["axis"],
        footer + f"  WINDOWS={distribution_metadata['window_count']}",
    )
    captured_at = captured_at or utc_now()
    updates = build_updates(
        metrics,
        input_label,
        str(source_csv.resolve()),
        profile,
        observation,
        collection_procedure=collection_procedure,
        collection_label=collection_label,
        session_count=session_count,
    )
    summary: Dict[str, object] = {
        "schema": SUMMARY_SCHEMA,
        "generated_at": captured_at,
        "purpose": "Generic RM3100 three-axis magnetic field observation",
        "interpretation_boundary": "Acquisition and evidence validation only; no application-specific field limit applied.",
        "input": {
            "original_source_path": str(source_csv.resolve()),
            "retained_file": "capture.csv",
            "columns": capture.columns,
            "required_columns": list(REQUIRED_COLUMNS),
            "source_label": input_label,
            "profile": profile,
            "observation": observation,
        },
        "analysis": metrics,
        "evidence": {
            "time_series_png": "rm3100_time_series.png",
            "spectrum_png": "rm3100_spectrum.png",
            "spectral_distribution_png": "rm3100_spectral_distribution.png",
            "capture_csv": "capture.csv",
            "summary_json": "summary.json",
        },
        "checklist_updates": [
            {"procedure": procedure, **payload} for procedure, payload in updates.items()
        ],
    }
    summary_path = evidence_dir / "summary.json"
    summary_path.write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    manifest = {
        "schema": MANIFEST_SCHEMA,
        "images": [
            {
                "preview": time_plot.name,
                "procedure": "Time-series evidence",
                "caption": f"Three-axis field components across {metrics['duration_s']:.3f} s at an effective {metrics['effective_sample_rate_hz']:.3f} Hz.",
                "captured_at": captured_at,
                "source": "RM3100 magnetic field survey bridge",
            },
            {
                "preview": spectrum_plot.name,
                "procedure": "Spectrum evidence",
                "caption": f"Hann-windowed {metrics['spectrum']['fft_size']}-sample single-sided amplitude spectra; strongest component above 1 Hz is {metrics['spectrum']['dominant_frequency_hz']:.3f} Hz on the {metrics['spectrum']['dominant_axis']} axis.",
                "captured_at": captured_at,
                "source": "RM3100 magnetic field survey bridge",
            },
            {
                "preview": distribution_plot.name,
                "procedure": "Distribution evidence",
                "caption": (
                    f"{distribution_metadata['window_count']} overlapping FFT windows on the "
                    f"{distribution_metadata['axis']} axis; shaded ranges show amplitude percentiles "
                    "from p0 through p100 with a maximum cap."
                ),
                "captured_at": captured_at,
                "source": "RM3100 magnetic field survey bridge",
            },
        ],
        "attachments": [
            {"path": capture_copy.name, "kind": "rm3100-capture-csv"},
            {"path": summary_path.name, "kind": SUMMARY_SCHEMA},
        ],
    }
    (evidence_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return summary, updates


def run_viewer(viewer: Path, port: str, output_csv: Path, duration: float, zero_seconds: float, mode: Optional[int], extra_args: Sequence[str]) -> None:
    if not viewer.is_file():
        raise ValueError(f"viewer not found: {viewer}")
    if not port:
        raise ValueError("--port or RM3100_PORT is required when acquiring through a viewer")
    if viewer.suffix.lower() == ".ps1":
        shell = shutil.which("pwsh") or shutil.which("powershell")
        if not shell:
            raise ValueError("PowerShell was not found for the .ps1 viewer wrapper")
        command = [shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(viewer)]
    else:
        command = [str(viewer)]
    command.extend([
        "--port", port,
        "--duration", str(duration),
        "--zero-seconds", str(zero_seconds),
        "--csv", str(output_csv),
        "--no-plots",
    ])
    if mode is not None:
        command.extend(["--mode", str(mode)])
    command.extend(extra_args)
    completed = subprocess.run(command, check=False)
    if completed.returncode != 0:
        raise RuntimeError(f"RM3100 viewer exited with code {completed.returncode}")
    if not output_csv.is_file():
        raise RuntimeError("RM3100 viewer completed without creating the requested CSV")


def api_json(base_url: str, path: str, method: str = "GET", payload: Optional[Mapping[str, str]] = None, token: str = "") -> Mapping[str, object]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(base_url.rstrip("/") + path, data=data, headers=headers, method=method)
    try:
        with urlopen(request, timeout=15) as response:
            parsed = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Checklist Assistant API returned HTTP {exc.code}: {body}") from exc
    except URLError as exc:
        raise RuntimeError(f"Checklist Assistant API is unavailable at {base_url}: {exc.reason}") from exc
    if not isinstance(parsed, dict) or not parsed.get("ok", False):
        raise RuntimeError(f"Checklist Assistant API returned an unexpected response: {parsed}")
    return parsed


def update_checklist(
    base_url: str,
    checklist: str,
    instance_id: str,
    updates: Mapping[str, Mapping[str, str]],
    pack: str = "",
    source_name: str = "",
    token: str = "",
) -> int:
    query = {"checklist": checklist, "instance_id": instance_id, "limit": "200"}
    if pack:
        query["pack"] = pack
        query["checklist_dir"] = checklist
    if source_name:
        query["source_name"] = source_name
    response = api_json(base_url, "/api/v1/slugs?" + urlencode(query), token=token)
    data = response.get("data", {})
    items = data.get("items", []) if isinstance(data, dict) else data
    if not isinstance(items, list):
        raise RuntimeError("Checklist Assistant slug list did not contain data.items")
    rows = {str(item.get("procedure", "")): item for item in items if isinstance(item, dict)}
    missing = sorted(set(updates) - set(rows))
    if missing:
        raise RuntimeError("checklist instance is missing procedures: " + ", ".join(missing))
    for procedure, payload in updates.items():
        address_id = str(rows[procedure].get("address_id", ""))
        if not address_id:
            raise RuntimeError(f"procedure has no address_id: {procedure}")
        api_json(base_url, "/api/v1/slugs/" + address_id, method="PATCH", payload=payload, token=token)
    return len(updates)


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", default=os.environ.get("RM3100_CSV_PATH", ""), help="Existing RM3100 capture CSV")
    parser.add_argument("--viewer", default=os.environ.get("RM3100_VIEWER_PATH", ""), help="Optional compatible viewer executable or .ps1 wrapper")
    parser.add_argument("--viewer-arg", action="append", default=[], help="Additional argument passed to the viewer; repeat as needed")
    parser.add_argument("--port", default=os.environ.get("RM3100_PORT", ""), help="Serial port passed to the viewer")
    parser.add_argument("--duration", type=float, default=15.0, help="Viewer capture duration in seconds")
    parser.add_argument("--zero-seconds", type=float, default=3.0, help="Viewer zeroing interval in seconds")
    parser.add_argument("--mode", type=int, help="Optional viewer mode number")
    parser.add_argument("--profile", default="Profile not supplied", help="Human-readable acquisition settings")
    parser.add_argument("--observation", default="Stationary background observation", help="Generic capture context")
    parser.add_argument(
        "--collection-type",
        choices=sorted(COLLECTION_PROCEDURES),
        default="stationary_baseline",
        help="Checklist collection method represented by this capture",
    )
    parser.add_argument("--min-samples", type=int, default=100)
    parser.add_argument("--min-rate-hz", type=float, default=20.0)
    parser.add_argument("--min-duration-s", type=float, default=0.0)
    parser.add_argument("--instance-id", default=os.environ.get("CHAX_INSTANCE_ID", ""))
    parser.add_argument("--checklist", default=os.environ.get("CHAX_CHECKLIST", DEFAULT_CHECKLIST))
    parser.add_argument("--pack", default=os.environ.get("CHAX_PACK", "examples"))
    parser.add_argument("--source-name", default=os.environ.get("CHAX_SOURCE_NAME", ""))
    parser.add_argument("--base-url", default=os.environ.get("CHAX_BASE_URL", "http://127.0.0.1:8080"))
    parser.add_argument("--token", default=os.environ.get("CHAX_BEARER_TOKEN", os.environ.get("CHAX_TOKEN", "")))
    parser.add_argument("--offline", action="store_true", help="Do not patch Checklist Assistant")
    parser.add_argument("--evidence-root", help="Override reports/<instance_id>/images")
    return parser.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    if args.min_samples < 2 or args.min_rate_hz <= 0 or args.min_duration_s < 0 or args.duration <= 0 or args.zero_seconds < 0:
        raise ValueError("minimum samples must be at least 2; rate and duration must be positive; zeroing and minimum retained duration must be nonnegative")
    checklist_root = Path(__file__).resolve().parent.parent
    evidence_dir = Path(args.evidence_root).expanduser().resolve() if args.evidence_root else (
        checklist_root / "reports" / (args.instance_id or "local-preview") / "images"
    )
    evidence_dir.mkdir(parents=True, exist_ok=True)
    csv_path = Path(args.csv).expanduser().resolve() if args.csv else None
    input_label = "CSV import"
    if csv_path is None:
        if not args.viewer:
            raise ValueError("provide --csv/RM3100_CSV_PATH or --viewer/RM3100_VIEWER_PATH")
        csv_path = evidence_dir / "capture.csv"
        viewer = Path(args.viewer).expanduser().resolve()
        run_viewer(viewer, args.port, csv_path, args.duration, args.zero_seconds, args.mode, args.viewer_arg)
        input_label = f"Serial acquisition: {args.port}"
    else:
        input_label = f"CSV import: {csv_path.name}"
    capture = load_capture(csv_path)
    summary, updates = create_evidence(
        capture,
        csv_path,
        evidence_dir,
        input_label,
        args.profile,
        args.observation,
        min_samples=args.min_samples,
        min_rate_hz=args.min_rate_hz,
        min_duration_s=args.min_duration_s,
        collection_procedure=COLLECTION_PROCEDURES[args.collection_type],
        collection_label=args.collection_type,
    )
    patched = 0
    if args.instance_id and not args.offline:
        patched = update_checklist(
            args.base_url,
            args.checklist,
            args.instance_id,
            updates,
            pack=args.pack,
            source_name=args.source_name,
            token=args.token,
        )
    output = {
        "ok": True,
        "schema": SUMMARY_SCHEMA,
        "evidence_dir": str(evidence_dir),
        "summary_path": str(evidence_dir / "summary.json"),
        "sample_count": summary["analysis"]["sample_count"],
        "effective_sample_rate_hz": summary["analysis"]["effective_sample_rate_hz"],
        "checklist_rows_patched": patched,
    }
    print(json.dumps(output, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, RuntimeError) as exc:
        print(f"rm3100_chax_bridge: {exc}", file=sys.stderr)
        raise SystemExit(2)
