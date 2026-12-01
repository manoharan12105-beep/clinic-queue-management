package com.clinicqueue.queue;

import com.fasterxml.jackson.annotation.JsonCreator;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import java.util.Set;
import tools.jackson.databind.JsonNode;

record RegistrationRequest(
    @NotBlank @Pattern(regexp = "[^\\x00]*") String patientName,
    @NotNull @PositiveOrZero Integer age,
    @NotBlank @Pattern(regexp = "[^\\x00]*") String mobile,
    @NotNull @Positive Long doctorId) {

  private static final Set<String> FIELDS = Set.of("patientName", "age", "mobile", "doctorId");

  @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
  static RegistrationRequest fromJson(JsonNode body) {
    if (!body.isObject() || !FIELDS.equals(body.propertyNames())) {
      throw new IllegalArgumentException("Invalid registration fields.");
    }
    var name = body.get("patientName");
    var age = body.get("age");
    var mobile = body.get("mobile");
    var doctorId = body.get("doctorId");
    if (!name.isString() || !age.isIntegralNumber() || !age.canConvertToInt()
        || !mobile.isString() || !doctorId.isIntegralNumber() || !doctorId.canConvertToLong()) {
      throw new IllegalArgumentException("Invalid registration field types.");
    }
    return new RegistrationRequest(name.stringValue(), age.intValue(), mobile.stringValue(),
        doctorId.longValue());
  }

  @Override
  public String toString() {
    return "RegistrationRequest[redacted]";
  }
}
