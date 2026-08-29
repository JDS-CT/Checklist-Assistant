#include <chax_embedded.h>

static const char SOURCE_ADDRESS[] =
    "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
static const char TARGET_ADDRESS[] =
    "FEDCBA9876543210GHJKMNPQRSTVWXYZ";

static const char *RELATIONSHIPS[] = {
    "passPropagateValidatedPass",
    "otherPropagateValidatedOther",
    "failPropagateValidatedFail"
};

static char output_line[224];
static char result_text[32];

void setup() {
  Serial.begin(115200);
}

void loop() {
  const unsigned long raw = (unsigned long)analogRead(A0);
  const unsigned long hundredths = (raw * 1000UL) / 1023UL;
  const float value = (float)hundredths / 100.0f;
  const chax_status status = chax_classify_high(value, 4.0f, 7.0f);
  size_t index;

  snprintf(result_text, sizeof(result_text), "%lu.%02lu unit",
           hundredths / 100UL, hundredths % 100UL);

  if (chax_write_state_jsonl(
          output_line, sizeof(output_line), SOURCE_ADDRESS, result_text,
          status, "Synthetic analog threshold observation") > 0u) {
    Serial.print(output_line);
  }

  for (index = 0u;
       index < sizeof(RELATIONSHIPS) / sizeof(RELATIONSHIPS[0]);
       ++index) {
    chax_status target_status;
    if (chax_validated_propagation_target(
            RELATIONSHIPS[index], status, &target_status) &&
        chax_write_status_jsonl(
            output_line, sizeof(output_line), TARGET_ADDRESS,
            target_status) > 0u) {
      Serial.print(output_line);
    }
  }

  delay(1000);
}
