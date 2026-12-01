package com.clinicqueue.queue;

import org.springframework.http.HttpStatus;

public final class QueueFailure extends RuntimeException {
  enum Reason {
    INVALID_REQUEST(HttpStatus.BAD_REQUEST, "The request is invalid."),
    DOCTOR_NOT_FOUND(HttpStatus.NOT_FOUND, "The selected doctor was not found."),
    VISIT_NOT_FOUND(HttpStatus.NOT_FOUND, "The visit was not found."),
    PATIENT_ALREADY_CALLED(HttpStatus.CONFLICT, "Complete the current visit before calling another."),
    QUEUE_EMPTY(HttpStatus.CONFLICT, "There are no waiting patients."),
    INVALID_VISIT_STATE(HttpStatus.CONFLICT, "The visit can no longer be transitioned."),
    QUEUE_POLICY_PENDING(HttpStatus.CONFLICT, "The queue has unfinished visits from an earlier clinic date.");

    private final HttpStatus status;
    private final String message;

    Reason(HttpStatus status, String message) {
      this.status = status;
      this.message = message;
    }
  }

  private final Reason reason;

  QueueFailure(Reason reason) {
    super(reason.message);
    this.reason = reason;
  }

  public HttpStatus status() {
    return reason.status;
  }

  public String code() {
    return reason.name();
  }
}
