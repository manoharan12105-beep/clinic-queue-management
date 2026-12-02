package com.clinicqueue.exception;

import com.clinicqueue.admin.AdminDoctorFailure;
import com.clinicqueue.display.DisplayFailure;
import com.clinicqueue.queue.QueueFailure;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.MissingServletRequestParameterException;

@RestControllerAdvice
class ApiExceptionHandler {
  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<ApiError> unavailable() {
    return ApiError.DATABASE_UNAVAILABLE.response(HttpStatus.SERVICE_UNAVAILABLE);
  }

  @ExceptionHandler({MethodArgumentNotValidException.class, HttpMessageNotReadableException.class,
      MethodArgumentTypeMismatchException.class, MissingServletRequestParameterException.class})
  ResponseEntity<ApiError> invalidRequest() {
    return new ApiError("INVALID_REQUEST", "The request is invalid.").response(HttpStatus.BAD_REQUEST);
  }

  @ExceptionHandler(BadCredentialsException.class)
  ResponseEntity<ApiError> invalidCredentials() {
    return new ApiError("INVALID_CREDENTIALS", "Invalid login or password.")
        .response(HttpStatus.UNAUTHORIZED);
  }

  @ExceptionHandler(QueueFailure.class)
  ResponseEntity<ApiError> queueFailure(QueueFailure failure) {
    return new ApiError(failure.code(), failure.getMessage()).response(failure.status());
  }

  @ExceptionHandler(DisplayFailure.class)
  ResponseEntity<ApiError> displayFailure(DisplayFailure failure) {
    return failure.error().response(failure.status());
  }

  @ExceptionHandler(AdminDoctorFailure.class)
  ResponseEntity<ApiError> adminDoctorFailure(AdminDoctorFailure failure) {
    return new ApiError(failure.code(), failure.getMessage()).response(failure.status());
  }
}
