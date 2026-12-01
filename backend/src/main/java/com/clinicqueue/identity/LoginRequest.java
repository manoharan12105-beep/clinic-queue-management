package com.clinicqueue.identity;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import java.nio.charset.StandardCharsets;

record LoginRequest(@NotBlank String login, String password) {
  @AssertTrue
  public boolean isPasswordValid() {
    return password != null && password.length() <= 72 && !password.isBlank()
        && StandardCharsets.UTF_8.newEncoder().canEncode(password)
        && password.getBytes(StandardCharsets.UTF_8).length <= 72;
  }

  @Override
  public String toString() {
    return "LoginRequest[redacted]";
  }
}
