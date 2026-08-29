#include "chax_embedded.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

static const char *source_address =
    "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
static const char *target_address =
    "FEDCBA9876543210GHJKMNPQRSTVWXYZ";

static void test_address_validation(void) {
  assert(chax_address_id_is_valid(source_address));
  assert(!chax_address_id_is_valid("0123456789ABCDEF"));
  assert(!chax_address_id_is_valid(
      "0123456789ABCDEFGHJKMNPQRSTVWXYI"));
  assert(!chax_address_id_is_valid(
      "0123456789abcdefghjkmnpqrstvwxyz"));
}

static void test_thresholds(void) {
  assert(chax_classify_high(4.0f, 4.0f, 7.0f) == CHAX_STATUS_PASS);
  assert(chax_classify_high(4.01f, 4.0f, 7.0f) == CHAX_STATUS_OTHER);
  assert(chax_classify_high(7.0f, 4.0f, 7.0f) == CHAX_STATUS_FAIL);
  assert(chax_classify_high(5.0f, 7.0f, 4.0f) == CHAX_STATUS_NA);
}

static void test_predicates(void) {
  static const char *subject_tokens[] = {"pass", "fail", "na", "other"};
  static const char *target_tokens[] = {"Pass", "Fail", "Na", "Other"};
  static const chax_status expected[] = {
      CHAX_STATUS_PASS, CHAX_STATUS_FAIL, CHAX_STATUS_NA, CHAX_STATUS_OTHER};
  chax_status subject;
  chax_status target;
  size_t subject_index;
  size_t target_index;
  char predicate[48];

  for (subject_index = 0u; subject_index < 4u; ++subject_index) {
    for (target_index = 0u; target_index < 4u; ++target_index) {
      snprintf(predicate, sizeof(predicate), "%sPropagateValidated%s",
               subject_tokens[subject_index], target_tokens[target_index]);
      assert(chax_parse_validated_propagation(
          predicate, &subject, &target));
      assert(subject == expected[subject_index]);
      assert(target == expected[target_index]);
    }
  }

  assert(chax_parse_validated_propagation(
      "failPropagateValidatedOther", &subject, &target));
  assert(subject == CHAX_STATUS_FAIL);
  assert(target == CHAX_STATUS_OTHER);

  assert(chax_validated_propagation_target(
      "otherPropagateValidatedOther", CHAX_STATUS_OTHER, &target));
  assert(target == CHAX_STATUS_OTHER);

  assert(!chax_validated_propagation_target(
      "passPropagateValidatedPass", CHAX_STATUS_FAIL, &target));
  assert(!chax_parse_validated_propagation(
      "passPropagateAndGatePass", &subject, &target));
  assert(!chax_parse_validated_propagation(
      "PassPropagateValidatedPass", &subject, &target));
}

static void test_jsonl(void) {
  char output[256];
  char too_small[16];
  size_t length = chax_write_state_jsonl(
      output, sizeof(output), source_address, "5.60 \"unit\"",
      CHAX_STATUS_OTHER, "Synthetic\nobservation");
  const char *expected =
      "{\"address_id\":\"0123456789ABCDEFGHJKMNPQRSTVWXYZ\","
      "\"result\":\"5.60 \\\"unit\\\"\",\"status\":\"Other\","
      "\"comment\":\"Synthetic\\nobservation\"}\n";

  assert(length == strlen(expected));
  assert(strcmp(output, expected) == 0);
  assert(chax_write_state_jsonl(
             too_small, sizeof(too_small), source_address, "5.60 unit",
             CHAX_STATUS_OTHER, "Synthetic observation") == 0u);
  assert(too_small[0] == '\0');

  length = chax_write_observation_jsonl(
      output, sizeof(output), source_address, "5.60 unit",
      "Classify at aggregator");
  assert(length == strlen(output));
  assert(strcmp(
             output,
             "{\"address_id\":\"0123456789ABCDEFGHJKMNPQRSTVWXYZ\","
             "\"result\":\"5.60 unit\","
             "\"comment\":\"Classify at aggregator\"}\n") == 0);
  assert(strstr(output, "\"status\"") == NULL);

  length = chax_write_status_jsonl(
      output, sizeof(output), target_address, CHAX_STATUS_FAIL);
  assert(length == strlen(output));
  assert(strcmp(
             output,
             "{\"address_id\":\"FEDCBA9876543210GHJKMNPQRSTVWXYZ\","
             "\"status\":\"Fail\"}\n") == 0);
}

int main(void) {
  test_address_validation();
  test_thresholds();
  test_predicates();
  test_jsonl();
  puts("chax_embedded_test ok");
  return 0;
}
