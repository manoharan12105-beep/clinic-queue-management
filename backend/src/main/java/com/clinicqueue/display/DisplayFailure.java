package com.clinicqueue.display;

import com.clinicqueue.exception.ApiError;
import org.springframework.http.HttpStatus;

public final class DisplayFailure extends RuntimeException {
  private final HttpStatus status;
  private final ApiError error;

  private DisplayFailure(HttpStatus status, ApiError error) {
    super(error.message());
    this.status = status;
    this.error = error;
  }

  static DisplayFailure unavailable() {
    return new DisplayFailure(HttpStatus.SERVICE_UNAVAILABLE,
        new ApiError("DISPLAY_UNAVAILABLE", "The public queue is temporarily unavailable."));
  }

  static DisplayFailure policyPending() {
    return new DisplayFailure(HttpStatus.CONFLICT,
        new ApiError("QUEUE_POLICY_PENDING", "The public queue is unavailable pending the clinic's queue policy."));
  }

  public HttpStatus status() {
    return status;
  }

  public ApiError error() {
    return error;
  }
}
