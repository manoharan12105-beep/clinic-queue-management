package com.clinicqueue.queue;

import static com.clinicqueue.queue.QueueFailure.Reason.QUEUE_POLICY_PENDING;

import com.clinicqueue.queue.QueueResponses.Completion;
import com.clinicqueue.queue.QueueResponses.DoctorQueue;
import com.clinicqueue.queue.QueueResponses.DoctorSummary;
import com.clinicqueue.queue.QueueResponses.DoctorVisit;
import com.clinicqueue.queue.QueueResponses.FrontDeskVisit;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class QueueRepository {
  private static final String EARLIER_UNFINISHED = """
      SELECT EXISTS (
        SELECT 1 FROM clinic_private.visit
        WHERE doctor_id = :doctorId AND clinic_date < :clinicDate AND state IN ('WAITING', 'CALLED')
      )
      """;
  private static final String DOCTOR_VISIT_COLUMNS = """
      v.id, v.queue_number, v.clinic_date, v.state,
      d.patient_name, d.age, v.registered_at, v.called_at, v.done_at
      """;
  private static final String DOCTOR_VISIT_SOURCE = """
      clinic_private.visit v JOIN clinic_private.visit_details d ON d.visit_id = v.id
      """;

  private final NamedParameterJdbcTemplate jdbc;

  QueueRepository(NamedParameterJdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  List<DoctorSummary> doctors() {
    return jdbc.query("""
        SELECT id, display_label FROM clinic_private.doctor WHERE active ORDER BY display_label, id
        """, (row, index) -> new DoctorSummary(row.getLong("id"), row.getString("display_label")));
  }

  Optional<DoctorSummary> activeDoctorForRegistration(long doctorId) {
    return jdbc.query("""
        SELECT id, display_label FROM clinic_private.doctor WHERE id = :doctorId AND active FOR SHARE
        """, Map.of("doctorId", doctorId),
        (row, index) -> new DoctorSummary(row.getLong("id"), row.getString("display_label")))
        .stream().findFirst();
  }

  int allocateNumber(long doctorId, LocalDate date) {
    return jdbc.queryForObject("""
        INSERT INTO clinic_private.queue_day AS counter (doctor_id, clinic_date, last_number)
        VALUES (:doctorId, :clinicDate, 1)
        ON CONFLICT (doctor_id, clinic_date)
        DO UPDATE SET last_number = counter.last_number + 1
        RETURNING last_number
        """, Map.of("doctorId", doctorId, "clinicDate", date), Integer.class);
  }

  long insertVisit(long doctorId, LocalDate date, int number, Instant registeredAt) {
    return jdbc.queryForObject("""
        INSERT INTO clinic_private.visit (doctor_id, clinic_date, queue_number, state, registered_at)
        VALUES (:doctorId, :clinicDate, :queueNumber, 'WAITING', :registeredAt)
        RETURNING id
        """, Map.of("doctorId", doctorId, "clinicDate", date, "queueNumber", number,
        "registeredAt", registeredAt.atOffset(ZoneOffset.UTC)), Long.class);
  }

  void insertDetails(long visitId, RegistrationRequest request) {
    jdbc.update("""
        INSERT INTO clinic_private.visit_details (visit_id, patient_name, age, mobile)
        VALUES (:visitId, :name, :age, :mobile)
        """, Map.of("visitId", visitId, "name", request.patientName(), "age", request.age(),
        "mobile", request.mobile()));
  }

  List<FrontDeskVisit> visitsRegisteredOn(LocalDate date) {
    return jdbc.query("""
        SELECT v.id, v.doctor_id, doc.display_label, v.queue_number, v.clinic_date, v.state,
               v.registered_at, d.patient_name, d.age, d.mobile, v.called_at, v.done_at
        FROM clinic_private.visit v
        JOIN clinic_private.visit_details d ON d.visit_id = v.id
        JOIN clinic_private.doctor doc ON doc.id = v.doctor_id
        WHERE v.clinic_date = :clinicDate
        ORDER BY v.registered_at, v.id
        """, Map.of("clinicDate", date), (row, index) -> new FrontDeskVisit(
        row.getLong("id"), new DoctorSummary(row.getLong("doctor_id"), row.getString("display_label")),
        row.getInt("queue_number"), row.getObject("clinic_date", LocalDate.class), state(row),
        instant(row, "registered_at"), row.getString("patient_name"), row.getInt("age"),
        row.getString("mobile"), instant(row, "called_at"), instant(row, "done_at")));
  }

  DoctorQueue doctorQueue(long doctorId, LocalDate date) {
    // The guard and both queue states are read from the same PostgreSQL statement snapshot.
    return jdbc.query("""
        WITH policy(blocked) AS (%s)
        SELECT policy.blocked, %s
        FROM policy
        LEFT JOIN (%s)
          ON NOT policy.blocked AND v.doctor_id = :doctorId AND v.clinic_date = :clinicDate
          AND v.state IN ('CALLED', 'WAITING')
        ORDER BY v.queue_number
        """.formatted(EARLIER_UNFINISHED, DOCTOR_VISIT_COLUMNS, DOCTOR_VISIT_SOURCE),
        Map.of("doctorId", doctorId, "clinicDate", date), rows -> {
          DoctorVisit current = null;
          List<DoctorVisit> waiting = new ArrayList<>();
          while (rows.next()) {
            if (rows.getBoolean("blocked")) {
              throw new QueueFailure(QUEUE_POLICY_PENDING);
            }
            if (rows.getObject("id") != null) {
              DoctorVisit visit = doctorVisit(rows);
              if (visit.state() == VisitState.CALLED) {
                current = visit;
              } else {
                waiting.add(visit);
              }
            }
          }
          return new DoctorQueue(date, current, waiting);
        });
  }

  boolean lockDoctor(long doctorId, long tokenVersion) {
    return !jdbc.queryForList("""
        SELECT id FROM clinic_private.doctor
        WHERE id = :doctorId AND active AND token_version = :tokenVersion FOR NO KEY UPDATE
        """, Map.of("doctorId", doctorId, "tokenVersion", tokenVersion), Long.class).isEmpty();
  }

  boolean hasEarlierUnfinished(long doctorId, LocalDate date) {
    return Boolean.TRUE.equals(jdbc.queryForObject(EARLIER_UNFINISHED,
        Map.of("doctorId", doctorId, "clinicDate", date), Boolean.class));
  }

  boolean hasCalledVisit(long doctorId) {
    return Boolean.TRUE.equals(jdbc.queryForObject("""
        SELECT EXISTS (
          SELECT 1 FROM clinic_private.visit WHERE doctor_id = :doctorId AND state = 'CALLED'
        )
        """, Map.of("doctorId", doctorId), Boolean.class));
  }

  Optional<Long> firstWaitingId(long doctorId, LocalDate date) {
    return jdbc.queryForList("""
        SELECT id FROM clinic_private.visit
        WHERE doctor_id = :doctorId AND clinic_date = :clinicDate AND state = 'WAITING'
        ORDER BY queue_number LIMIT 1
        """, Map.of("doctorId", doctorId, "clinicDate", date), Long.class).stream().findFirst();
  }

  int call(long doctorId, long visitId, LocalDate date, Instant calledAt) {
    return jdbc.update("""
        UPDATE clinic_private.visit SET state = 'CALLED', called_at = :calledAt
        WHERE doctor_id = :doctorId AND id = :visitId AND clinic_date = :clinicDate AND state = 'WAITING'
        """, Map.of("doctorId", doctorId, "visitId", visitId, "clinicDate", date,
        "calledAt", calledAt.atOffset(ZoneOffset.UTC)));
  }

  Optional<DoctorVisit> doctorVisit(long doctorId, long visitId) {
    return jdbc.query("""
        SELECT %s FROM %s WHERE v.doctor_id = :doctorId AND v.id = :visitId
        """.formatted(DOCTOR_VISIT_COLUMNS, DOCTOR_VISIT_SOURCE),
        Map.of("doctorId", doctorId, "visitId", visitId),
        (row, index) -> doctorVisit(row)).stream().findFirst();
  }

  boolean hasVisit(long doctorId, long visitId) {
    return Boolean.TRUE.equals(jdbc.queryForObject("""
        SELECT EXISTS (
          SELECT 1 FROM clinic_private.visit WHERE doctor_id = :doctorId AND id = :visitId
        )
        """, Map.of("doctorId", doctorId, "visitId", visitId), Boolean.class));
  }

  Optional<Completion> complete(long doctorId, long visitId, LocalDate date, Instant doneAt) {
    return jdbc.query("""
        UPDATE clinic_private.visit SET state = 'DONE', done_at = :doneAt
        WHERE doctor_id = :doctorId AND id = :visitId AND clinic_date = :clinicDate AND state = 'CALLED'
        RETURNING id, queue_number, state, registered_at, called_at, done_at
        """, Map.of("doctorId", doctorId, "visitId", visitId, "clinicDate", date,
        "doneAt", doneAt.atOffset(ZoneOffset.UTC)), (row, index) -> new Completion(
        row.getLong("id"), row.getInt("queue_number"), state(row), instant(row, "registered_at"),
        instant(row, "called_at"), instant(row, "done_at"))).stream().findFirst();
  }

  private DoctorVisit doctorVisit(ResultSet row) throws SQLException {
    return new DoctorVisit(row.getLong("id"), row.getInt("queue_number"),
        row.getObject("clinic_date", LocalDate.class), state(row), row.getString("patient_name"),
        row.getInt("age"), instant(row, "registered_at"), instant(row, "called_at"), instant(row, "done_at"));
  }

  private VisitState state(ResultSet row) throws SQLException {
    return VisitState.valueOf(row.getString("state"));
  }

  private Instant instant(ResultSet row, String column) throws SQLException {
    var value = row.getObject(column, OffsetDateTime.class);
    return value == null ? null : value.toInstant();
  }
}
