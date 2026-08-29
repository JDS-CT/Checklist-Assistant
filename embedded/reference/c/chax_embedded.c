#include "chax_embedded.h"

#include <string.h>

typedef struct chax_writer {
  char *output;
  size_t capacity;
  size_t length;
  int ok;
} chax_writer;

static int chax_is_base32_character(char value) {
  static const char alphabet[] = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  return strchr(alphabet, value) != NULL;
}

int chax_address_id_is_valid(const char *address_id) {
  size_t index;
  if (address_id == NULL) {
    return 0;
  }
  for (index = 0; index < CHAX_ADDRESS_ID_LENGTH; ++index) {
    if (address_id[index] == '\0' ||
        !chax_is_base32_character(address_id[index])) {
      return 0;
    }
  }
  return address_id[CHAX_ADDRESS_ID_LENGTH] == '\0';
}

chax_status chax_classify_high(float value, float pass_max, float fail_min) {
  if (value != value || pass_max != pass_max || fail_min != fail_min ||
      pass_max >= fail_min) {
    return CHAX_STATUS_NA;
  }
  if (value <= pass_max) {
    return CHAX_STATUS_PASS;
  }
  if (value < fail_min) {
    return CHAX_STATUS_OTHER;
  }
  return CHAX_STATUS_FAIL;
}

const char *chax_status_text(chax_status status) {
  switch (status) {
    case CHAX_STATUS_PASS:
      return "Pass";
    case CHAX_STATUS_FAIL:
      return "Fail";
    case CHAX_STATUS_NA:
      return "NA";
    case CHAX_STATUS_OTHER:
      return "Other";
    default:
      return NULL;
  }
}

static int chax_parse_subject(const char *predicate,
                              chax_status *subject_status,
                              const char **remainder) {
  if (strncmp(predicate, "pass", 4u) == 0) {
    *subject_status = CHAX_STATUS_PASS;
    *remainder = predicate + 4;
    return 1;
  }
  if (strncmp(predicate, "fail", 4u) == 0) {
    *subject_status = CHAX_STATUS_FAIL;
    *remainder = predicate + 4;
    return 1;
  }
  if (strncmp(predicate, "other", 5u) == 0) {
    *subject_status = CHAX_STATUS_OTHER;
    *remainder = predicate + 5;
    return 1;
  }
  if (strncmp(predicate, "na", 2u) == 0) {
    *subject_status = CHAX_STATUS_NA;
    *remainder = predicate + 2;
    return 1;
  }
  return 0;
}

static int chax_parse_target(const char *target, chax_status *target_status) {
  if (strcmp(target, "Pass") == 0) {
    *target_status = CHAX_STATUS_PASS;
    return 1;
  }
  if (strcmp(target, "Fail") == 0) {
    *target_status = CHAX_STATUS_FAIL;
    return 1;
  }
  if (strcmp(target, "Other") == 0) {
    *target_status = CHAX_STATUS_OTHER;
    return 1;
  }
  if (strcmp(target, "Na") == 0) {
    *target_status = CHAX_STATUS_NA;
    return 1;
  }
  return 0;
}

int chax_parse_validated_propagation(const char *predicate,
                                     chax_status *subject_status,
                                     chax_status *target_status) {
  static const char relation[] = "PropagateValidated";
  const char *remainder;
  chax_status parsed_subject;
  chax_status parsed_target;

  if (predicate == NULL || subject_status == NULL || target_status == NULL ||
      !chax_parse_subject(predicate, &parsed_subject, &remainder) ||
      strncmp(remainder, relation, sizeof(relation) - 1u) != 0 ||
      !chax_parse_target(remainder + sizeof(relation) - 1u, &parsed_target)) {
    return 0;
  }

  *subject_status = parsed_subject;
  *target_status = parsed_target;
  return 1;
}

int chax_validated_propagation_target(const char *predicate,
                                      chax_status current_subject_status,
                                      chax_status *target_status) {
  chax_status trigger;
  chax_status target;
  if (target_status == NULL ||
      !chax_parse_validated_propagation(predicate, &trigger, &target) ||
      trigger != current_subject_status) {
    return 0;
  }
  *target_status = target;
  return 1;
}

static void chax_writer_put(chax_writer *writer, char value) {
  if (!writer->ok) {
    return;
  }
  if (writer->length + 1u >= writer->capacity) {
    writer->ok = 0;
    return;
  }
  writer->output[writer->length++] = value;
}

static void chax_writer_text(chax_writer *writer, const char *text) {
  while (writer->ok && *text != '\0') {
    chax_writer_put(writer, *text++);
  }
}

static void chax_writer_hex_escape(chax_writer *writer, unsigned char value) {
  static const char hex[] = "0123456789ABCDEF";
  chax_writer_text(writer, "\\u00");
  chax_writer_put(writer, hex[(value >> 4u) & 0x0Fu]);
  chax_writer_put(writer, hex[value & 0x0Fu]);
}

static void chax_writer_json_string(chax_writer *writer, const char *text) {
  const unsigned char *cursor = (const unsigned char *)text;
  chax_writer_put(writer, '"');
  while (writer->ok && *cursor != '\0') {
    switch (*cursor) {
      case '"':
        chax_writer_text(writer, "\\\"");
        break;
      case '\\':
        chax_writer_text(writer, "\\\\");
        break;
      case '\b':
        chax_writer_text(writer, "\\b");
        break;
      case '\f':
        chax_writer_text(writer, "\\f");
        break;
      case '\n':
        chax_writer_text(writer, "\\n");
        break;
      case '\r':
        chax_writer_text(writer, "\\r");
        break;
      case '\t':
        chax_writer_text(writer, "\\t");
        break;
      default:
        if (*cursor < 0x20u) {
          chax_writer_hex_escape(writer, *cursor);
        } else {
          chax_writer_put(writer, (char)*cursor);
        }
        break;
    }
    ++cursor;
  }
  chax_writer_put(writer, '"');
}

static size_t chax_writer_finish(chax_writer *writer) {
  if (!writer->ok) {
    if (writer->capacity > 0u) {
      writer->output[0] = '\0';
    }
    return 0u;
  }
  chax_writer_put(writer, '\n');
  if (!writer->ok) {
    if (writer->capacity > 0u) {
      writer->output[0] = '\0';
    }
    return 0u;
  }
  writer->output[writer->length] = '\0';
  return writer->length;
}

static int chax_writer_begin(chax_writer *writer,
                             char *output,
                             size_t output_capacity,
                             const char *address_id) {
  if (output == NULL || output_capacity == 0u) {
    return 0;
  }
  output[0] = '\0';
  if (writer == NULL || !chax_address_id_is_valid(address_id)) {
    return 0;
  }
  writer->output = output;
  writer->capacity = output_capacity;
  writer->length = 0u;
  writer->ok = 1;
  chax_writer_text(writer, "{\"address_id\":");
  chax_writer_json_string(writer, address_id);
  if (!writer->ok) {
    writer->output[0] = '\0';
    return 0;
  }
  return 1;
}

size_t chax_write_state_jsonl(char *output,
                              size_t output_capacity,
                              const char *address_id,
                              const char *result,
                              chax_status status,
                              const char *comment) {
  chax_writer writer;
  const char *status_text = chax_status_text(status);
  if (output != NULL && output_capacity > 0u) {
    output[0] = '\0';
  }
  if (result == NULL || comment == NULL || status_text == NULL ||
      !chax_writer_begin(&writer, output, output_capacity, address_id)) {
    return 0u;
  }
  chax_writer_text(&writer, ",\"result\":");
  chax_writer_json_string(&writer, result);
  chax_writer_text(&writer, ",\"status\":");
  chax_writer_json_string(&writer, status_text);
  chax_writer_text(&writer, ",\"comment\":");
  chax_writer_json_string(&writer, comment);
  chax_writer_put(&writer, '}');
  return chax_writer_finish(&writer);
}

size_t chax_write_observation_jsonl(char *output,
                                    size_t output_capacity,
                                    const char *address_id,
                                    const char *result,
                                    const char *comment) {
  chax_writer writer;
  if (output != NULL && output_capacity > 0u) {
    output[0] = '\0';
  }
  if (result == NULL || comment == NULL ||
      !chax_writer_begin(&writer, output, output_capacity, address_id)) {
    return 0u;
  }
  chax_writer_text(&writer, ",\"result\":");
  chax_writer_json_string(&writer, result);
  chax_writer_text(&writer, ",\"comment\":");
  chax_writer_json_string(&writer, comment);
  chax_writer_put(&writer, '}');
  return chax_writer_finish(&writer);
}

size_t chax_write_status_jsonl(char *output,
                               size_t output_capacity,
                               const char *address_id,
                               chax_status status) {
  chax_writer writer;
  const char *status_text = chax_status_text(status);
  if (output != NULL && output_capacity > 0u) {
    output[0] = '\0';
  }
  if (status_text == NULL ||
      !chax_writer_begin(&writer, output, output_capacity, address_id)) {
    return 0u;
  }
  chax_writer_text(&writer, ",\"status\":");
  chax_writer_json_string(&writer, status_text);
  chax_writer_put(&writer, '}');
  return chax_writer_finish(&writer);
}
