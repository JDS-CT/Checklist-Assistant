# Arduino serial E2 example

This sketch reads a synthetic analog channel, classifies the scaled value, and
writes CHAX minimal-update JSONL to the serial port. It also applies three
fixed validated status relationships so a downstream line-condition
procedure follows Pass, Other, or Fail.

To try it:

1. Install `chax_embedded.c` and `chax_embedded.h` from
   `embedded/reference/c` as an Arduino library, or copy both beside the
   sketch.
2. Open `arduino_serial.ino` in the Arduino IDE.
3. Select a board with an analog input and at least a 256-byte output buffer.
4. Upload and open the serial monitor at 115200 baud.

The analog scaling and thresholds are deliberately synthetic. A real sensor
binding must define calibration, units, stale-data behavior, and safe
thresholds for its own application.

## First physical measurement

Verified on an Arduino Uno R3 using:

- board profile: `arduino:avr:uno`;
- Arduino AVR Boards core: 1.8.8;
- Arduino CLI: 1.5.1;
- program storage: 5,622 of 32,256 bytes (17%);
- global/static RAM: 826 of 2,048 bytes (40%); and
- remaining RAM reported for stack and locals: 1,222 bytes.

The sketch was uploaded over USB serial and six consecutive LF-delimited JSON
objects were read back with valid 32-character addresses, canonical statuses,
and the required source result/comment fields. The floating analog input
produced a synthetic `Other` observation during that check.

These figures include Arduino core and serial overhead. They are evidence for
this exact build, not a memory guarantee for other boards, cores, transports,
or compiler versions.
