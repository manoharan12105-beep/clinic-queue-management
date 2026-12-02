package com.clinicqueue.identity;

import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class DoctorAccountAccess {
  private final JdbcTemplate jdbc;

  DoctorAccountAccess(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  Optional<StaffPrincipal> activePrincipal(StaffPrincipal principal) {
    if (principal.role() != StaffRole.DOCTOR) {
      return Optional.of(principal);
    }
    return jdbc.query("""
        SELECT token_version FROM clinic_private.doctor WHERE id = ? AND active
        """, (row, index) -> new StaffPrincipal(principal.accountId(), principal.role(), principal.doctorId(),
        row.getLong("token_version")), principal.doctorId()).stream().findFirst();
  }
}
