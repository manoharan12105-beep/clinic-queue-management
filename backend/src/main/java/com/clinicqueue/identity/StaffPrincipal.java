package com.clinicqueue.identity;

public record StaffPrincipal(long accountId, StaffRole role, Long doctorId, long doctorTokenVersion) {
  public StaffPrincipal(long accountId, StaffRole role, Long doctorId) {
    this(accountId, role, doctorId, 0);
  }

  public StaffPrincipal {
    if (accountId <= 0 || role == null
        || (role == StaffRole.DOCTOR ? doctorId == null || doctorId <= 0 || doctorTokenVersion < 0
            : doctorId != null || doctorTokenVersion != 0)) {
      throw new IllegalArgumentException("Invalid staff identity.");
    }
  }
}
