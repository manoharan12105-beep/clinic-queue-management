package com.clinicqueue.admin;

import org.springframework.http.HttpStatus;

public final class AdminDoctorFailure extends RuntimeException {
  enum Reason {
    DOCTOR_NOT_FOUND(HttpStatus.NOT_FOUND, "The doctor was not found."),
    DUPLICATE_LOGIN(HttpStatus.CONFLICT, "That staff login is already in use."),
    DOCTOR_HAS_UNFINISHED_VISITS(HttpStatus.CONFLICT, "Complete the doctor's unfinished visits before deactivating."),
    INVALID_REQUEST(HttpStatus.BAD_REQUEST, "Use an ordered date range of at most 90 days, page 0–1000, and size 1–100.");

    final HttpStatus status;
    final String message;

    Reason(HttpStatus status, String message) {
      this.status = status;
      this.message = message;
    }
  }

  private final Reason reason;

  AdminDoctorFailure(Reason reason) {
    super(reason.message);
    this.reason = reason;
  }

  public String code() { return reason.name(); }
  public HttpStatus status() { return reason.status; }
}
