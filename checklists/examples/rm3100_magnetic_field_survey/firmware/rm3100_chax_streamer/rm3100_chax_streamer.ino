#include <Arduino.h>
#include <Wire.h>

// Generic RM3100-to-Checklist-Assistant serial streamer.
// Target: Arduino Uno-compatible boards, including R4 Minima and WiFi;
// RM3100 I2C address pins for 0x20.

namespace {

constexpr uint8_t kRm3100Address = 0x20;
constexpr uint8_t kDataReadyPin = 9;
constexpr unsigned long kSerialBaud = 115200;
constexpr unsigned long kI2cClock = 400000;
constexpr unsigned long kDataReadyTimeoutMs = 200;
constexpr uint8_t kBatchCount = 10;

constexpr uint8_t kCmmRegister = 0x01;
constexpr uint8_t kCycleCountXMsbRegister = 0x04;
constexpr uint8_t kTmrcRegister = 0x0B;
constexpr uint8_t kMeasurementRegister = 0x24;
constexpr uint8_t kBistRegister = 0x33;
constexpr uint8_t kStatusRegister = 0x34;
constexpr uint8_t kHandshakeRegister = 0x35;
constexpr uint8_t kRevisionRegister = 0x36;

constexpr uint8_t kSync0 = 0xA5;
constexpr uint8_t kSync1 = 0x5A;
constexpr uint8_t kBatchFrame = 0xB0;
constexpr uint8_t kTmrcFrame = 0xC0;
constexpr uint8_t kBistFrame = 0xC1;
constexpr uint8_t kHandshakeFrame = 0xC2;
constexpr uint8_t kRevisionFrame = 0xC3;
constexpr uint8_t kStatusFrame = 0xC4;
constexpr uint8_t kAcquisitionStateFrame = 0xC5;
constexpr uint8_t kCycleCountFrame = 0xC6;
constexpr uint8_t kProtocolFrame = 0xCF;

bool acquisitionRunning = false;
uint16_t cycleCount = 200;

uint8_t readRegister(uint8_t address) {
  Wire.beginTransmission(kRm3100Address);
  Wire.write(address);
  if (Wire.endTransmission(false) != 0) return 0;
  delayMicroseconds(2);
  if (Wire.requestFrom(kRm3100Address, static_cast<uint8_t>(1)) != 1) return 0;
  return static_cast<uint8_t>(Wire.read());
}

bool writeRegister(uint8_t address, uint8_t value) {
  Wire.beginTransmission(kRm3100Address);
  Wire.write(address);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

void sendControl(uint8_t type, const uint8_t* payload, uint8_t length) {
  uint8_t checksum = 0;
  for (uint8_t index = 0; index < length; ++index) checksum ^= payload[index];
  Serial.write(kSync0);
  Serial.write(kSync1);
  Serial.write(type);
  Serial.write(length);
  if (length) Serial.write(payload, length);
  Serial.write(checksum);
}

void reportByte(uint8_t type, uint8_t value) {
  sendControl(type, &value, 1);
}

void reportCycleCount() {
  const uint8_t payload[] = {
    static_cast<uint8_t>((cycleCount >> 8) & 0xFF),
    static_cast<uint8_t>(cycleCount & 0xFF),
  };
  sendControl(kCycleCountFrame, payload, sizeof(payload));
}

void reportProtocol() {
  const uint8_t payload[] = {1};
  sendControl(kProtocolFrame, payload, sizeof(payload));
}

void stopContinuous() {
  writeRegister(kCmmRegister, 0x78);
  acquisitionRunning = false;
}

void startContinuous() {
  writeRegister(kCmmRegister, 0x79);
  acquisitionRunning = true;
}

bool setCycleCount(uint16_t value) {
  const uint8_t msb = static_cast<uint8_t>((value >> 8) & 0xFF);
  const uint8_t lsb = static_cast<uint8_t>(value & 0xFF);
  Wire.beginTransmission(kRm3100Address);
  Wire.write(kCycleCountXMsbRegister);
  for (uint8_t axis = 0; axis < 3; ++axis) {
    Wire.write(msb);
    Wire.write(lsb);
  }
  if (Wire.endTransmission() != 0) return false;
  cycleCount = value;
  return true;
}

bool waitForDataReady() {
  const unsigned long started = millis();
  while (digitalRead(kDataReadyPin) == LOW) {
    if (millis() - started > kDataReadyTimeoutMs) return false;
  }
  return true;
}

bool readSample(uint8_t* output) {
  if (!waitForDataReady()) return false;
  Wire.beginTransmission(kRm3100Address);
  Wire.write(kMeasurementRegister);
  if (Wire.endTransmission() != 0) return false;
  if (Wire.requestFrom(kRm3100Address, static_cast<uint8_t>(9)) != 9) return false;
  for (uint8_t index = 0; index < 9; ++index) output[index] = Wire.read();
  return true;
}

void sendSamples(const uint8_t* payload, uint8_t count) {
  const uint16_t payloadLength = static_cast<uint16_t>(count) * 9;
  uint8_t checksum = 0;
  for (uint16_t index = 0; index < payloadLength; ++index) checksum ^= payload[index];
  Serial.write(kSync0);
  Serial.write(kSync1);
  if (count == 1) {
    Serial.write(static_cast<uint8_t>(9));
  } else {
    Serial.write(kBatchFrame);
    Serial.write(count);
  }
  Serial.write(payload, payloadLength);
  Serial.write(checksum);
}

uint32_t parseNumber(const char* text) {
  if (!text || !*text) return 0;
  const int base = text[0] == '0' && (text[1] == 'x' || text[1] == 'X') ? 16 : 10;
  return strtoul(text, nullptr, base);
}

bool validTmrc(uint8_t value) {
  return value >= 0x92 && value <= 0x9F;
}

void handleCommand(char* line) {
  char* command = strtok(line, " \t");
  char* argument = strtok(nullptr, " \t");
  if (!command) return;

  if (strcmp(command, "STOP") == 0) {
    stopContinuous();
    reportByte(kAcquisitionStateFrame, 0);
    return;
  }
  if (strcmp(command, "START") == 0) {
    startContinuous();
    reportByte(kAcquisitionStateFrame, 1);
    return;
  }
  if (strcmp(command, "REVID") == 0) {
    reportByte(kRevisionFrame, readRegister(kRevisionRegister));
    return;
  }
  if (strcmp(command, "STATUS") == 0) {
    reportByte(kStatusFrame, readRegister(kStatusRegister));
    return;
  }
  if (strcmp(command, "CHAX") == 0) {
    reportProtocol();
    return;
  }
  if (strcmp(command, "CC") == 0) {
    if (argument) {
      const uint32_t requested = parseNumber(argument);
      if (requested > 0 && requested <= 65535) setCycleCount(static_cast<uint16_t>(requested));
    }
    reportCycleCount();
    return;
  }
  if (strcmp(command, "TMRC") == 0) {
    if (argument) {
      const uint8_t requested = static_cast<uint8_t>(parseNumber(argument));
      if (validTmrc(requested)) writeRegister(kTmrcRegister, requested);
    }
    reportByte(kTmrcFrame, readRegister(kTmrcRegister));
    return;
  }
  if (strcmp(command, "BIST") == 0) {
    if (argument) writeRegister(kBistRegister, static_cast<uint8_t>(parseNumber(argument)));
    reportByte(kBistFrame, readRegister(kBistRegister));
    return;
  }
  if (strcmp(command, "HSHAKE") == 0) {
    if (argument) writeRegister(kHandshakeRegister, static_cast<uint8_t>(parseNumber(argument)));
    reportByte(kHandshakeFrame, readRegister(kHandshakeRegister));
  }
}

void pollCommands() {
  static char buffer[40];
  static uint8_t length = 0;
  while (Serial.available() > 0) {
    const char character = static_cast<char>(Serial.read());
    if (character == '\n' || character == '\r') {
      if (length) {
        buffer[length] = '\0';
        handleCommand(buffer);
        length = 0;
      }
    } else if (length < static_cast<uint8_t>(sizeof(buffer) - 1)) {
      buffer[length++] = character;
    }
  }
}

}  // namespace

void setup() {
  pinMode(kDataReadyPin, INPUT);
  pinMode(SDA, INPUT_PULLUP);
  pinMode(SCL, INPUT_PULLUP);
  Wire.begin();
  Wire.setClock(kI2cClock);
  Serial.begin(kSerialBaud);
  delay(100);
  stopContinuous();
  setCycleCount(cycleCount);
  reportProtocol();
  reportByte(kRevisionFrame, readRegister(kRevisionRegister));
  reportByte(kAcquisitionStateFrame, 0);
}

void loop() {
  pollCommands();
  if (!acquisitionRunning) {
    delay(1);
    return;
  }

  static uint8_t payload[kBatchCount * 9];
  uint8_t count = 0;
  for (uint8_t index = 0; index < kBatchCount && acquisitionRunning; ++index) {
    pollCommands();
    if (!acquisitionRunning) break;
    if (!readSample(payload + static_cast<uint16_t>(index) * 9)) break;
    count += 1;
  }
  if (count) sendSamples(payload, count);
}
