package com.clinicqueue.exception;

import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class ApiExceptionHandler {
  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<ApiError> unavailable() {
    return ApiError.DATABASE_UNAVAILABLE.response(HttpStatus.SERVICE_UNAVAILABLE);
  }

  @ExceptionHandler({MethodArgumentNotValidException.class, HttpMessageNotReadableException.class})
  ResponseEntity<ApiError> invalidRequest() {
    return new ApiError("INVALID_REQUEST", "The request is invalid.").response(HttpStatus.BAD_REQUEST);
  }

  @ExceptionHandler(BadCredentialsException.class)
  ResponseEntity<ApiError> invalidCredentials() {
    return new ApiError("INVALID_CREDENTIALS", "Invalid login or password.")
        .response(HttpStatus.UNAUTHORIZED);
  }
}
