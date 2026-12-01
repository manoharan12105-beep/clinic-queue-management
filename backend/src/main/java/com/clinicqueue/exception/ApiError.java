package com.clinicqueue.exception;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

public record ApiError(String code, String message) {
  public static final ApiError DATABASE_UNAVAILABLE =
      new ApiError("DATABASE_UNAVAILABLE", "The API cannot reach the database.");

  ResponseEntity<ApiError> response(HttpStatus status) {
    return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(this);
  }
}
