#ifndef CHAX_EMBEDDED_H
#define CHAX_EMBEDDED_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

#define CHAX_ADDRESS_ID_LENGTH 32u

typedef enum chax_status {
  CHAX_STATUS_PASS = 0,
  CHAX_STATUS_FAIL = 1,
  CHAX_STATUS_NA = 2,
  CHAX_STATUS_OTHER = 3
} chax_status;

/*
 * Validate an uppercase, 32-character Crockford Base32 address_id.
 * Provisioning should normally perform this check before flashing a device.
 */
int chax_address_id_is_valid(const char *address_id);

/*
 * Classify a high-is-bad scalar. Invalid thresholds or NaN produce NA.
 *
 * value <= pass_max                 -> Pass
 * pass_max < value < fail_min       -> Other
 * value >= fail_min                 -> Fail
 */
chax_status chax_classify_high(float value, float pass_max, float fail_min);

const char *chax_status_text(chax_status status);

/*
 * Parse the canonical one-to-one status predicate subset:
 *   <pass|fail|other|na>PropagateValidated<Pass|Fail|Other|Na>
 *
 * Returns 1 on success and 0 for unsupported or malformed tokens.
 */
int chax_parse_validated_propagation(const char *predicate,
                                     chax_status *subject_status,
                                     chax_status *target_status);

/*
 * Resolve an active validated propagation. Returns 1 only when the predicate
 * is supported and its subject status matches current_subject_status.
 */
int chax_validated_propagation_target(const char *predicate,
                                      chax_status current_subject_status,
                                      chax_status *target_status);

/*
 * Write one LF-terminated UTF-8 JSONL update without allocation.
 * The return value is the byte count excluding the terminating NUL.
 * A return value of 0 means invalid input or insufficient output capacity.
 */
size_t chax_write_state_jsonl(char *output,
                              size_t output_capacity,
                              const char *address_id,
                              const char *result,
                              chax_status status,
                              const char *comment);

/*
 * Write an E1 addressed observation for classification by an aggregator.
 * Deliberately omits status because this emitter has not compared the result
 * with a locally provisioned policy.
 */
size_t chax_write_observation_jsonl(char *output,
                                    size_t output_capacity,
                                    const char *address_id,
                                    const char *result,
                                    const char *comment);

/*
 * Write the status-only update used by PropagateValidated.
 */
size_t chax_write_status_jsonl(char *output,
                               size_t output_capacity,
                               const char *address_id,
                               chax_status status);

#ifdef __cplusplus
}
#endif

#endif
