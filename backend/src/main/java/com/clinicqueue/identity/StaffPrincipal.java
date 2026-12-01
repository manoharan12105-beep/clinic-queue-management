package com.clinicqueue.identity;

public record StaffPrincipal(long accountId, StaffRole role, Long doctorId) {
  public StaffPrincipal {
    if (accountId <= 0 || role == null
        || (role == StaffRole.DOCTOR ? doctorId == null || doctorId <= 0 : doctorId != null)) {
      throw new IllegalArgumentException("Invalid staff identity.");
    }
  }
}
