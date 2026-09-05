(function (global) {
  "use strict";

  const SYNC_0 = 0xA5;
  const SYNC_1 = 0x5A;
  const BATCH = 0xB0;
  const CONTROL_NAMES = Object.freeze({
    0xC0: "tmrc",
    0xC1: "bist",
    0xC2: "handshake",
    0xC3: "revision",
    0xC4: "status",
    0xC5: "acquisition-state",
    0xC6: "cycle-count",
    0xCF: "protocol",
  });

  function signed24(a, b, c) {
    let value = (a << 16) | (b << 8) | c;
    if (value & 0x800000) value |= 0xFF000000;
    return value | 0;
  }

  function decodeSample(bytes, offset) {
    return {
      x_counts: signed24(bytes[offset], bytes[offset + 1], bytes[offset + 2]),
      y_counts: signed24(bytes[offset + 3], bytes[offset + 4], bytes[offset + 5]),
      z_counts: signed24(bytes[offset + 6], bytes[offset + 7], bytes[offset + 8]),
    };
  }

  function xor(bytes, start, length) {
    let checksum = 0;
    for (let index = 0; index < length; index += 1) checksum ^= bytes[start + index];
    return checksum;
  }

  class FrameParser {
    constructor() {
      this.buffer = [];
      this.discardedBytes = 0;
      this.checksumErrors = 0;
      this.frames = 0;
    }

    push(chunk) {
      for (const byte of chunk) this.buffer.push(byte);
      const output = [];
      while (this.buffer.length >= 3) {
        if (this.buffer[0] !== SYNC_0 || this.buffer[1] !== SYNC_1) {
          this.buffer.shift();
          this.discardedBytes += 1;
          continue;
        }

        const code = this.buffer[2];
        if (code === 9) {
          if (this.buffer.length < 13) break;
          if (xor(this.buffer, 3, 9) !== this.buffer[12]) {
            this.buffer.shift();
            this.checksumErrors += 1;
            continue;
          }
          output.push({ kind: "samples", samples: [decodeSample(this.buffer, 3)] });
          this.buffer.splice(0, 13);
          this.frames += 1;
          continue;
        }

        if (code === BATCH) {
          if (this.buffer.length < 4) break;
          const count = this.buffer[3];
          if (count === 0) {
            this.buffer.shift();
            this.discardedBytes += 1;
            continue;
          }
          const payloadLength = count * 9;
          const frameLength = 4 + payloadLength + 1;
          if (this.buffer.length < frameLength) break;
          if (xor(this.buffer, 4, payloadLength) !== this.buffer[4 + payloadLength]) {
            this.buffer.shift();
            this.checksumErrors += 1;
            continue;
          }
          const samples = [];
          for (let index = 0; index < count; index += 1) {
            samples.push(decodeSample(this.buffer, 4 + index * 9));
          }
          output.push({ kind: "samples", samples });
          this.buffer.splice(0, frameLength);
          this.frames += 1;
          continue;
        }

        if (Object.prototype.hasOwnProperty.call(CONTROL_NAMES, code)) {
          if (this.buffer.length < 5) break;
          const length = this.buffer[3];
          const frameLength = 4 + length + 1;
          if (this.buffer.length < frameLength) break;
          if (xor(this.buffer, 4, length) !== this.buffer[4 + length]) {
            this.buffer.shift();
            this.checksumErrors += 1;
            continue;
          }
          output.push({
            kind: "control",
            type: code,
            name: CONTROL_NAMES[code],
            payload: this.buffer.slice(4, 4 + length),
          });
          this.buffer.splice(0, frameLength);
          this.frames += 1;
          continue;
        }

        this.buffer.shift();
        this.discardedBytes += 1;
      }
      return output;
    }
  }

  function gainForCycleCount(cycleCount) {
    return 0.3671 * Number(cycleCount) + 1.5;
  }

  function convertCounts(sample, cycleCount) {
    const gain = gainForCycleCount(cycleCount);
    const x = sample.x_counts / gain;
    const y = sample.y_counts / gain;
    const z = sample.z_counts / gain;
    return {
      ...sample,
      x_uT: x,
      y_uT: y,
      z_uT: z,
      mag_uT: Math.hypot(x, y, z),
    };
  }

  function splitCsvLine(line) {
    const values = [];
    let value = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"') {
        if (quoted && line[index + 1] === '"') {
          value += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (character === "," && !quoted) {
        values.push(value);
        value = "";
      } else {
        value += character;
      }
    }
    values.push(value);
    return values;
  }

  function parseCsv(text) {
    const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) throw new Error("CSV must contain a header and at least one sample.");
    const headers = splitCsvLine(lines[0]).map((value) => value.trim());
    for (const required of ["elapsed_s", "x_uT", "y_uT", "z_uT"]) {
      if (!headers.includes(required)) throw new Error(`CSV is missing required column ${required}.`);
    }
    if (lines.length > 200001) throw new Error("CSV exceeds the browser demo limit of 200,000 samples.");

    const samples = [];
    for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
      const values = splitCsvLine(lines[lineIndex]);
      const row = {};
      headers.forEach((header, index) => { row[header] = values[index] ?? ""; });
      const sample = {};
      for (const field of headers) {
        if (row[field] === "") continue;
        const numeric = Number(row[field]);
        sample[field] = Number.isFinite(numeric) ? numeric : row[field];
      }
      if (![sample.elapsed_s, sample.x_uT, sample.y_uT, sample.z_uT].every(Number.isFinite)) {
        throw new Error(`CSV line ${lineIndex + 1} contains a non-numeric required value.`);
      }
      if (!Number.isFinite(sample.mag_uT)) {
        sample.mag_uT = Math.hypot(sample.x_uT, sample.y_uT, sample.z_uT);
      }
      samples.push(sample);
    }
    samples.sort((left, right) => left.elapsed_s - right.elapsed_s);
    const origin = samples[0].elapsed_s;
    for (const sample of samples) sample.elapsed_s -= origin;
    return { headers, samples };
  }

  function encodeSigned24(value) {
    const unsigned = value < 0 ? 0x1000000 + value : value;
    return [(unsigned >> 16) & 0xFF, (unsigned >> 8) & 0xFF, unsigned & 0xFF];
  }

  function runSelfTest() {
    const payload = [
      ...encodeSigned24(123456),
      ...encodeSigned24(-654321),
      ...encodeSigned24(42),
    ];
    const frame = new Uint8Array([SYNC_0, SYNC_1, 9, ...payload, xor(payload, 0, payload.length)]);
    const parser = new FrameParser();
    const first = parser.push(frame.slice(0, 5));
    const second = parser.push(frame.slice(5));
    if (first.length !== 0 || second.length !== 1) throw new Error("Fragmented frame parsing failed.");
    const sample = second[0].samples[0];
    if (sample.x_counts !== 123456 || sample.y_counts !== -654321 || sample.z_counts !== 42) {
      throw new Error("Signed 24-bit decoding failed.");
    }
    const parsed = parseCsv("elapsed_s,x_uT,y_uT,z_uT\n2,1,2,3\n3,2,3,4\n");
    if (parsed.samples.length !== 2 || parsed.samples[0].elapsed_s !== 0) {
      throw new Error("CSV parsing failed.");
    }
    return { passed: true, checks: 3 };
  }

  global.RM3100Protocol = Object.freeze({
    FrameParser,
    CONTROL_NAMES,
    convertCounts,
    gainForCycleCount,
    parseCsv,
    runSelfTest,
  });
})(window);
