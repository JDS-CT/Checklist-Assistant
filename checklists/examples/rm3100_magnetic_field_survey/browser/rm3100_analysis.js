(function (global) {
  "use strict";

  const AXES = ["x", "y", "z"];
  const COLORS = Object.freeze({ x: "#00a6a6", y: "#ef8a17", z: "#6b73d9" });

  function mean(values) {
    return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  }

  function quantile(values, q) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const position = (sorted.length - 1) * q;
    const low = Math.floor(position);
    const fraction = position - low;
    return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * fraction;
  }

  function extrema(values) {
    let minimum = Infinity;
    let maximum = -Infinity;
    for (const value of values) {
      if (value < minimum) minimum = value;
      if (value > maximum) maximum = value;
    }
    return { minimum, maximum };
  }

  function medianDelta(samples) {
    const deltas = [];
    for (let index = 1; index < samples.length; index += 1) {
      const delta = samples[index].elapsed_s - samples[index - 1].elapsed_s;
      if (delta > 0 && Number.isFinite(delta)) deltas.push(delta);
    }
    return quantile(deltas, 0.5);
  }

  function previousPowerOfTwo(value) {
    if (value < 2) return 1;
    return 2 ** Math.floor(Math.log2(value));
  }

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i += 1) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let length = 2; length <= n; length <<= 1) {
      const angle = -2 * Math.PI / length;
      const wLengthRe = Math.cos(angle);
      const wLengthIm = Math.sin(angle);
      for (let offset = 0; offset < n; offset += length) {
        let wRe = 1;
        let wIm = 0;
        for (let j = 0; j < length / 2; j += 1) {
          const even = offset + j;
          const odd = even + length / 2;
          const oddRe = re[odd] * wRe - im[odd] * wIm;
          const oddIm = re[odd] * wIm + im[odd] * wRe;
          re[odd] = re[even] - oddRe;
          im[odd] = im[even] - oddIm;
          re[even] += oddRe;
          im[even] += oddIm;
          const nextRe = wRe * wLengthRe - wIm * wLengthIm;
          wIm = wRe * wLengthIm + wIm * wLengthRe;
          wRe = nextRe;
        }
      }
    }
  }

  function amplitudeSpectrum(values, sampleRate, requestedLength) {
    const n = Math.min(8192, previousPowerOfTwo(requestedLength || values.length));
    if (n < 8) return { frequencies: [], amplitudes: [], fftLength: n };
    const start = Math.max(0, values.length - n);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    let windowSum = 0;
    const localMean = mean(values.slice(start, start + n));
    for (let index = 0; index < n; index += 1) {
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (n - 1));
      re[index] = (values[start + index] - localMean) * window;
      windowSum += window;
    }
    fft(re, im);
    const frequencies = [];
    const amplitudes = [];
    for (let index = 0; index <= n / 2; index += 1) {
      frequencies.push(index * sampleRate / n);
      const edgeFactor = index === 0 || index === n / 2 ? 1 : 2;
      amplitudes.push(edgeFactor * Math.hypot(re[index], im[index]) / windowSum);
    }
    return { frequencies, amplitudes, fftLength: n };
  }

  function analyze(samples) {
    if (!Array.isArray(samples) || samples.length < 8) {
      throw new Error("At least eight finite samples are required for analysis.");
    }
    const delta = medianDelta(samples);
    if (!(delta > 0)) throw new Error("Sample timestamps do not define a positive sample interval.");
    const sampleRate = 1 / delta;
    const means = {};
    const rms = {};
    for (const axis of AXES) {
      const values = samples.map((sample) => sample[`${axis}_uT`]);
      if (!values.every(Number.isFinite)) throw new Error(`Samples contain invalid ${axis}_uT data.`);
      means[axis] = mean(values);
      rms[axis] = Math.sqrt(mean(values.map((value) => (value - means[axis]) ** 2)));
    }
    const magnitudes = samples.map((sample) => Number.isFinite(sample.mag_uT)
      ? sample.mag_uT
      : Math.hypot(sample.x_uT, sample.y_uT, sample.z_uT));
    const meanVectorMagnitude = Math.hypot(means.x, means.y, means.z);
    const rmsVectorDeviation = Math.sqrt(mean(samples.map((sample) =>
      (sample.x_uT - means.x) ** 2 +
      (sample.y_uT - means.y) ** 2 +
      (sample.z_uT - means.z) ** 2)));
    const dominantAxis = AXES.reduce((best, axis) => rms[axis] > rms[best] ? axis : best, "x");

    const spectra = {};
    let strongest = { axis: dominantAxis, frequency_hz: 0, amplitude_uT: 0 };
    for (const axis of AXES) {
      const spectrum = amplitudeSpectrum(samples.map((sample) => sample[`${axis}_uT`]), sampleRate);
      spectra[axis] = spectrum;
      for (let index = 0; index < spectrum.frequencies.length; index += 1) {
        if (spectrum.frequencies[index] >= 1 && spectrum.amplitudes[index] > strongest.amplitude_uT) {
          strongest = {
            axis,
            frequency_hz: spectrum.frequencies[index],
            amplitude_uT: spectrum.amplitudes[index],
          };
        }
      }
    }

    const magnitudeRange = extrema(magnitudes);
    return {
      sample_count: samples.length,
      duration_s: samples[samples.length - 1].elapsed_s - samples[0].elapsed_s,
      sample_rate_hz: sampleRate,
      mean_uT: means,
      mean_vector_magnitude_uT: meanVectorMagnitude,
      rms_axis_uT: rms,
      rms_vector_deviation_uT: rmsVectorDeviation,
      magnitude_peak_to_peak_uT: magnitudeRange.maximum - magnitudeRange.minimum,
      dominant_axis: dominantAxis,
      strongest_component: strongest,
      spectra,
    };
  }

  function occupancy(samples, analysis) {
    const sampleRate = analysis.sample_rate_hz;
    const windowLength = Math.min(1024, previousPowerOfTwo(Math.floor(sampleRate)));
    if (windowLength < 16 || samples.length < windowLength * 2) return null;
    const step = Math.max(1, Math.floor(windowLength / 2));
    const axis = analysis.dominant_axis;
    const windows = [];
    for (let start = 0; start + windowLength <= samples.length; start += step) {
      windows.push(amplitudeSpectrum(
        samples.slice(start, start + windowLength).map((sample) => sample[`${axis}_uT`]),
        sampleRate,
        windowLength,
      ));
    }
    if (windows.length < 2) return null;
    const frequencies = windows[0].frequencies;
    const bands = frequencies.map((_, index) => {
      const values = windows.map((window) => window.amplitudes[index]);
      return {
        p0: quantile(values, 0),
        p25: quantile(values, 0.25),
        p50: quantile(values, 0.5),
        p75: quantile(values, 0.75),
        p90: quantile(values, 0.9),
        p99: quantile(values, 0.99),
        p100: quantile(values, 1),
      };
    });
    return { axis, frequencies, bands, window_count: windows.length, fft_length: windowLength };
  }

  function canvas(title, subtitle) {
    const element = document.createElement("canvas");
    element.width = 1200;
    element.height = 620;
    const context = element.getContext("2d");
    context.fillStyle = "#fbfdfd";
    context.fillRect(0, 0, element.width, element.height);
    context.fillStyle = "#173b57";
    context.font = "700 27px Segoe UI, Arial";
    context.fillText(title, 74, 48);
    context.fillStyle = "#5d6c73";
    context.font = "16px Segoe UI, Arial";
    context.fillText(subtitle, 74, 76);
    return { element, context, plot: { left: 82, top: 105, right: 1160, bottom: 545 } };
  }

  function axes(context, plot, xLabel, yLabel, xMax, yMin, yMax, dark = false) {
    context.strokeStyle = dark ? "rgba(255,255,255,.22)" : "#cbd8dc";
    context.fillStyle = "#60717a";
    context.font = "13px Consolas, monospace";
    context.lineWidth = 1;
    for (let step = 0; step <= 5; step += 1) {
      const x = plot.left + (plot.right - plot.left) * step / 5;
      const y = plot.bottom - (plot.bottom - plot.top) * step / 5;
      context.beginPath(); context.moveTo(x, plot.top); context.lineTo(x, plot.bottom); context.stroke();
      context.beginPath(); context.moveTo(plot.left, y); context.lineTo(plot.right, y); context.stroke();
      context.fillText((xMax * step / 5).toFixed(xMax < 10 ? 2 : 1), x - 15, plot.bottom + 22);
      context.fillText((yMin + (yMax - yMin) * step / 5).toFixed(2), 18, y + 4);
    }
    context.font = "15px Segoe UI, Arial";
    context.fillText(xLabel, (plot.left + plot.right) / 2 - 35, plot.bottom + 55);
    context.save();
    context.translate(18, (plot.top + plot.bottom) / 2 + 38);
    context.rotate(-Math.PI / 2);
    context.fillText(yLabel, 0, 0);
    context.restore();
  }

  function line(context, points, color, width = 2) {
    if (!points.length) return;
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    points.forEach(([x, y], index) => index ? context.lineTo(x, y) : context.moveTo(x, y));
    context.stroke();
  }

  function timeSeriesCanvas(samples, label) {
    const duration = Math.max(0.001, samples[samples.length - 1].elapsed_s);
    const values = samples.flatMap((sample) => AXES.map((axis) => sample[`${axis}_uT_zero`] ?? sample[`${axis}_uT`]));
    const range = extrema(values);
    let yMin = range.minimum;
    let yMax = range.maximum;
    if (yMin === yMax) { yMin -= 1; yMax += 1; }
    const margin = (yMax - yMin) * 0.08;
    yMin -= margin; yMax += margin;
    const { element, context, plot } = canvas("Three-axis magnetic field history", label);
    axes(context, plot, "Retained time (s)", "Field (µT, zero-relative when available)", duration, yMin, yMax);
    const stride = Math.max(1, Math.floor(samples.length / (plot.right - plot.left)));
    for (const axis of AXES) {
      const points = [];
      for (let index = 0; index < samples.length; index += stride) {
        const sample = samples[index];
        const value = sample[`${axis}_uT_zero`] ?? sample[`${axis}_uT`];
        points.push([
          plot.left + sample.elapsed_s / duration * (plot.right - plot.left),
          plot.bottom - (value - yMin) / (yMax - yMin) * (plot.bottom - plot.top),
        ]);
      }
      line(context, points, COLORS[axis], 2);
      context.fillStyle = COLORS[axis];
      context.fillText(axis.toUpperCase(), plot.right - 90 + AXES.indexOf(axis) * 28, 72);
    }
    return element;
  }

  function spectrumCanvas(analysis, label) {
    const maxFrequency = Math.min(analysis.sample_rate_hz / 2, 200);
    const allAmplitudes = AXES.flatMap((axis) => analysis.spectra[axis].amplitudes.filter((_, index) =>
      analysis.spectra[axis].frequencies[index] <= maxFrequency));
    const yMax = Math.max(1e-6, quantile(allAmplitudes, 0.995) * 1.15, analysis.strongest_component.amplitude_uT * 1.1);
    const { element, context, plot } = canvas("Single-sided amplitude spectrum", label);
    axes(context, plot, "Frequency (Hz)", "Amplitude (µT)", maxFrequency, 0, yMax);
    for (const axis of AXES) {
      const spectrum = analysis.spectra[axis];
      const points = [];
      for (let index = 0; index < spectrum.frequencies.length; index += 1) {
        if (spectrum.frequencies[index] > maxFrequency) break;
        points.push([
          plot.left + spectrum.frequencies[index] / maxFrequency * (plot.right - plot.left),
          plot.bottom - Math.min(1, spectrum.amplitudes[index] / yMax) * (plot.bottom - plot.top),
        ]);
      }
      line(context, points, COLORS[axis], axis === analysis.dominant_axis ? 2.4 : 1.4);
    }
    return element;
  }

  function bandPath(context, occupancyData, plot, maxFrequency, yMax, lower, upper) {
    const indices = occupancyData.frequencies
      .map((frequency, index) => ({ frequency, index }))
      .filter((entry) => entry.frequency <= maxFrequency);
    context.beginPath();
    indices.forEach(({ frequency, index }, position) => {
      const x = plot.left + frequency / maxFrequency * (plot.right - plot.left);
      const y = plot.bottom - occupancyData.bands[index][upper] / yMax * (plot.bottom - plot.top);
      position ? context.lineTo(x, y) : context.moveTo(x, y);
    });
    [...indices].reverse().forEach(({ frequency, index }) => {
      const x = plot.left + frequency / maxFrequency * (plot.right - plot.left);
      const y = plot.bottom - occupancyData.bands[index][lower] / yMax * (plot.bottom - plot.top);
      context.lineTo(x, y);
    });
    context.closePath();
  }

  function occupancyCanvas(data, analysis, label) {
    if (!data) return null;
    const maxFrequency = Math.min(analysis.sample_rate_hz / 2, 200);
    const capValues = data.bands
      .filter((_, index) => data.frequencies[index] <= maxFrequency)
      .map((band) => band.p100);
    const yMax = Math.max(1e-6, quantile(capValues, 0.995) * 1.12, extrema(capValues).maximum * 0.4);
    const { element, context, plot } = canvas(
      "FFT occupancy bands and maximum cap",
      `${label} · dominant axis ${data.axis.toUpperCase()} · ${data.window_count} overlapping windows`,
    );
    const gradient = context.createLinearGradient(0, plot.top, 0, plot.bottom);
    gradient.addColorStop(0, "#123450"); gradient.addColorStop(1, "#071c2d");
    context.fillStyle = gradient;
    context.fillRect(plot.left, plot.top, plot.right - plot.left, plot.bottom - plot.top);
    axes(context, plot, "Frequency (Hz)", "Amplitude (µT)", maxFrequency, 0, yMax, true);

    bandPath(context, data, plot, maxFrequency, yMax, "p0", "p100");
    context.fillStyle = "rgba(58, 143, 201, .35)"; context.fill();
    bandPath(context, data, plot, maxFrequency, yMax, "p25", "p90");
    context.fillStyle = "rgba(42, 162, 214, .45)"; context.fill();
    bandPath(context, data, plot, maxFrequency, yMax, "p25", "p75");
    context.fillStyle = "rgba(25, 188, 220, .55)"; context.fill();

    const cap = [];
    const p90 = [];
    const median = [];
    data.frequencies.forEach((frequency, index) => {
      if (frequency > maxFrequency) return;
      const x = plot.left + frequency / maxFrequency * (plot.right - plot.left);
      const project = (value) => plot.bottom - Math.min(1, value / yMax) * (plot.bottom - plot.top);
      cap.push([x, project(data.bands[index].p100)]);
      p90.push([x, project(data.bands[index].p90)]);
      median.push([x, project(data.bands[index].p50)]);
    });
    line(context, median, "#45e4e4", 1.5);
    line(context, p90, "#f4a640", 1.8);
    line(context, cap, "rgba(255,255,255,.92)", 4.5);
    line(context, cap, "#f6c46b", 1.2);
    return element;
  }

  function formatNumber(value, digits = 4) {
    return Number.isFinite(value) ? Number(value).toFixed(digits) : "";
  }

  function toCsv(samples) {
    const headers = [
      "elapsed_s", "index", "x_counts", "y_counts", "z_counts",
      "x_uT", "y_uT", "z_uT", "mag_uT",
      "x_uT_zero", "y_uT_zero", "z_uT_zero", "mag_uT_zero",
      "x_mG", "y_mG", "z_mG", "mag_mG",
      "x_mG_zero", "y_mG_zero", "z_mG_zero", "mag_mG_zero",
    ];
    const rows = [headers.join(",")];
    samples.forEach((sample, index) => {
      const xz = sample.x_uT_zero ?? sample.x_uT;
      const yz = sample.y_uT_zero ?? sample.y_uT;
      const zz = sample.z_uT_zero ?? sample.z_uT;
      const mz = sample.mag_uT_zero ?? Math.hypot(xz, yz, zz);
      rows.push([
        formatNumber(sample.elapsed_s, 6), index,
        Number.isFinite(sample.x_counts) ? sample.x_counts : "",
        Number.isFinite(sample.y_counts) ? sample.y_counts : "",
        Number.isFinite(sample.z_counts) ? sample.z_counts : "",
        formatNumber(sample.x_uT, 6), formatNumber(sample.y_uT, 6),
        formatNumber(sample.z_uT, 6), formatNumber(sample.mag_uT, 6),
        formatNumber(xz, 6), formatNumber(yz, 6), formatNumber(zz, 6), formatNumber(mz, 6),
        formatNumber(sample.x_uT * 10, 6), formatNumber(sample.y_uT * 10, 6),
        formatNumber(sample.z_uT * 10, 6), formatNumber(sample.mag_uT * 10, 6),
        formatNumber(xz * 10, 6), formatNumber(yz * 10, 6),
        formatNumber(zz * 10, 6), formatNumber(mz * 10, 6),
      ].join(","));
    });
    return `${rows.join("\n")}\n`;
  }

  function runSelfTest() {
    const sampleRate = 64;
    const samples = Array.from({ length: 256 }, (_, index) => {
      const elapsed = index / sampleRate;
      const x = 5 + Math.sin(2 * Math.PI * 8 * elapsed);
      return { elapsed_s: elapsed, x_uT: x, y_uT: 2, z_uT: -1, mag_uT: Math.hypot(x, 2, -1) };
    });
    const result = analyze(samples);
    if (Math.abs(result.strongest_component.frequency_hz - 8) > 0.3) {
      throw new Error("FFT peak self-test failed.");
    }
    if (!occupancy(samples, result)) throw new Error("Occupancy self-test failed.");
    return { passed: true, checks: 2 };
  }

  global.RM3100Analysis = Object.freeze({
    analyze,
    occupancy,
    occupancyCanvas,
    spectrumCanvas,
    timeSeriesCanvas,
    toCsv,
    runSelfTest,
  });
})(window);
