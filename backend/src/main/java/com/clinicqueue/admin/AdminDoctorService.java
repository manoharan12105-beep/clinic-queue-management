package com.clinicqueue.admin;

import static com.clinicqueue.admin.AdminDoctorFailure.Reason.DOCTOR_HAS_UNFINISHED_VISITS;
import static com.clinicqueue.admin.AdminDoctorFailure.Reason.DOCTOR_NOT_FOUND;
import static com.clinicqueue.admin.AdminDoctorFailure.Reason.DUPLICATE_LOGIN;
import static com.clinicqueue.admin.AdminDoctorFailure.Reason.INVALID_REQUEST;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class AdminDoctorService {
  private static final String DOCTORS = """
      SELECT d.id, d.display_label, d.active, a.login FROM clinic_private.doctor d
      LEFT JOIN clinic_private.staff_account a ON a.doctor_id = d.id
      """;
  private static final RowMapper<Doctor> DOCTOR = (row, index) -> new Doctor(row.getString("id"),
      row.getString("display_label"), row.getString("login"), row.getBoolean("active"));

  private final JdbcTemplate jdbc;
  private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();

  AdminDoctorService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  List<Doctor> list() {
    return jdbc.query(DOCTORS + " ORDER BY d.display_label, d.id", DOCTOR);
  }

  Doctor detail(long id) {
    return jdbc.query(DOCTORS + " WHERE d.id = ?", DOCTOR, id).stream().findFirst()
        .orElseThrow(() -> new AdminDoctorFailure(DOCTOR_NOT_FOUND));
  }

  @Transactional
  public Doctor create(String label, String login, String password) {
    try {
      long id = jdbc.queryForObject("SELECT clinic_private.create_doctor_account(?, ?, ?)", Long.class,
          label, login, passwords.encode(password));
      return detail(id);
    } catch (DuplicateKeyException conflict) {
      throw new AdminDoctorFailure(DUPLICATE_LOGIN);
    }
  }

  @Transactional
  public Doctor rename(long id, String label) {
    if (jdbc.update("UPDATE clinic_private.doctor SET display_label = ? WHERE id = ?", label, id) != 1) {
      throw new AdminDoctorFailure(DOCTOR_NOT_FOUND);
    }
    return detail(id);
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Doctor changeStatus(long id, boolean active) {
    boolean current = jdbc.query("""
        SELECT active FROM clinic_private.doctor WHERE id = ? FOR NO KEY UPDATE
        """, (row, index) -> row.getBoolean(1), id).stream().findFirst()
        .orElseThrow(() -> new AdminDoctorFailure(DOCTOR_NOT_FOUND));
    if (current == active) {
      return detail(id);
    }
    if (!active && Boolean.TRUE.equals(jdbc.queryForObject("""
        SELECT EXISTS (SELECT 1 FROM clinic_private.visit WHERE doctor_id = ? AND state IN ('WAITING', 'CALLED'))
        """, Boolean.class, id))) {
      throw new AdminDoctorFailure(DOCTOR_HAS_UNFINISHED_VISITS);
    }
    jdbc.update("""
        UPDATE clinic_private.doctor SET active = ?, token_version = token_version + ? WHERE id = ?
        """, active, active ? 0 : 1, id);
    return detail(id);
  }

  History history(long id, LocalDate from, LocalDate to, int page, int size) {
    if (from.isBefore(LocalDate.of(1, 1, 1)) || to.isAfter(LocalDate.of(9999, 12, 31)) || from.isAfter(to)
        || ChronoUnit.DAYS.between(from, to) >= 90 || page < 0 || page > 1000 || size < 1 || size > 100) {
      throw new AdminDoctorFailure(INVALID_REQUEST);
    }
    detail(id);
    var visits = jdbc.query("""
        SELECT clinic_date, queue_number, state, registered_at, called_at, done_at
        FROM clinic_private.visit WHERE doctor_id = ? AND clinic_date BETWEEN ? AND ?
        ORDER BY clinic_date DESC, id DESC LIMIT ? OFFSET ?
        """, (row, index) -> new Visit(row.getObject("clinic_date", LocalDate.class), row.getInt("queue_number"),
        row.getString("state"), instant(row.getObject("registered_at", OffsetDateTime.class)),
        instant(row.getObject("called_at", OffsetDateTime.class)), instant(row.getObject("done_at", OffsetDateTime.class))),
        id, from, to, size + 1, page * size);
    return new History(page, size, visits.size() > size && page < 1000,
        List.copyOf(visits.subList(0, Math.min(size, visits.size()))));
  }

  private static Instant instant(OffsetDateTime value) {
    return value == null ? null : value.toInstant();
  }

  record Doctor(String doctorId, String displayLabel, String login, boolean active) {}
  record Visit(LocalDate clinicDate, int queueNumber, String state, Instant registeredAt, Instant calledAt, Instant doneAt) {}
  record History(int page, int size, boolean hasNext, List<Visit> visits) {}
}
