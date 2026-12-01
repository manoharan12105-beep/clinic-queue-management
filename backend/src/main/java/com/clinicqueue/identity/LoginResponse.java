package com.clinicqueue.identity;

record LoginResponse(String accessToken, String tokenType, long expiresIn, StaffRole role) {
  @Override
  public String toString() {
    return "LoginResponse[redacted]";
  }
}
