package com.clinicqueue.queue;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.DriverManager;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    useMainMethod = SpringBootTest.UseMainMethod.ALWAYS, properties = {
    "debug=false",
    "logging.level.root=INFO",
    "server.address=127.0.0.1",
    "spring.datasource.username=clinic_app",
    "spring.datasource.password=disposable-test"
})
@Import(QueueIntegrationTest.TestTimeConfiguration.class)
@EnabledIfEnvironmentVariable(named = "CLINIC_AUTH_TEST_DB_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/clinic_auth_verify")
class QueueIntegrationTest {
  private static final String DATABASE_URL = System.getenv("CLINIC_AUTH_TEST_DB_URL");
  private static final String SIGNING_KEY =
      Base64.getEncoder().encodeToString(new SecureRandom().generateSeed(32));
  private static final String DOCTORS = "/api/front-desk/doctors";
  private static final String VISITS = "/api/front-desk/visits";
  private static final String TODAY = VISITS + "/today";
  private static final String QUEUE = "/api/doctor/queue";
  private static final String CALL = QUEUE + "/call-next";
  private static final Instant START = Instant.parse("2099-12-01T09:00:00Z");
  private static final String PASSWORD = "synthetic-phase-five-password";
  private static final String HASH = new BCryptPasswordEncoder().encode(PASSWORD);

  @Autowired
  private ObjectMapper json;

  @Autowired
  private TestClock clock;

  @LocalServerPort
  private int port;

  private final HttpClient http = HttpClient.newHttpClient();
  private long doctorA;
  private long doctorB;
  private String desk;
  private String a;
  private String b;

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", () -> DATABASE_URL);
    registry.add("clinic.auth.jwt-secret-base64", () -> SIGNING_KEY);
  }

  @BeforeEach
  void seedDoctorsAndAuthenticate() throws Exception {
    clock.set(START);
    doctorA = number("INSERT INTO clinic_private.doctor(display_label) VALUES ('Phase 5 A') RETURNING id");
    doctorB = number("INSERT INTO clinic_private.doctor(display_label) VALUES ('Phase 5 B') RETURNING id");
    desk = account("phase5-desk-" + doctorA, "FRONT_DESK", null);
    a = account("phase5-doctor-" + doctorA, "DOCTOR", doctorA);
    b = account("phase5-doctor-" + doctorB, "DOCTOR", doctorB);
  }

  @Test
  void routesEnforceRolesAndDoctorListIncludesProvisionedDoctors() throws Exception {
    long unlinked = number("INSERT INTO clinic_private.doctor(display_label) VALUES ('Provisioned only') RETURNING id");
    for (String path : List.of(DOCTORS, TODAY)) {
      error(send(get(path, null)), 401, "UNAUTHORIZED");
      error(send(get(path, a)), 403, "FORBIDDEN");
    }
    error(send(post(VISITS, null, registration(doctorA, "Synthetic"))), 401, "UNAUTHORIZED");
    error(send(post(VISITS, a, registration(doctorA, "Synthetic"))), 403, "FORBIDDEN");
    error(send(get(QUEUE, null)), 401, "UNAUTHORIZED");
    error(send(get(QUEUE, desk)), 403, "FORBIDDEN");
    for (String path : List.of(CALL, done(1))) {
      error(send(post(path, null, null)), 401, "UNAUTHORIZED");
      error(send(post(path, desk, null)), 403, "FORBIDDEN");
    }
    JsonNode doctors = success(send(get(DOCTORS, desk)), 200, false);
    assertThat(doctors.valueStream().map(node -> node.get("doctorId").longValue()))
        .contains(doctorA, doctorB, unlinked);
    doctors.forEach(node ->
        assertThat(node.propertyNames()).containsExactlyInAnyOrder("doctorId", "displayLabel"));
  }

  @Test
  void registrationValidatesTheExactJsonContractAndTodayReturnsDetailsInOrder() throws Exception {
    String body = registration(doctorA, "Synthetic Alice");
    for (String invalid : List.of(
        "{", "[]", "null", "{}", body.replace("Synthetic Alice", " "),
        body.replace("+000123", ""), body.replace("\"age\":32", "\"age\":-1"),
        body.replace("\"age\":32", "\"age\":32.5"), body.replace("\"age\":32", "\"age\":\"32\""),
        body.replace("\"age\":32", "\"age\":2147483648"),
        body.replace("\"doctorId\":" + doctorA, "\"doctorId\":0"),
        body.replace("\"doctorId\":" + doctorA, "\"doctorId\":\"" + doctorA + "\""),
        body.replace("}", ",\"queueNumber\":999}"), body.replace("}", ",\"clinicDate\":\"2099-12-02\"}"),
        body.replace("}", ",\"unexpected\":null}"))) {
      error(send(post(VISITS, desk, invalid)), 400, "INVALID_REQUEST");
    }
    error(send(post(VISITS, desk, registration(Long.MAX_VALUE, "Unknown clinician"))), 404, "DOCTOR_NOT_FOUND");
    assertThat(number("SELECT count(*) FROM clinic_private.queue_day WHERE doctor_id=?", doctorA)).isZero();

    JsonNode first = register(doctorA, "Synthetic Alice");
    assertThat(first.propertyNames()).containsExactlyInAnyOrder(
        "visitId", "doctor", "queueNumber", "clinicDate", "state", "registeredAt");
    assertThat(first.get("queueNumber").intValue()).isEqualTo(1);
    assertThat(first.get("doctor").get("doctorId").longValue()).isEqualTo(doctorA);
    assertThat(first.get("state").stringValue()).isEqualTo("WAITING");
    assertThat(first.get("registeredAt").stringValue()).isEqualTo(START.toString());
    JsonNode second = register(doctorA, "Synthetic Bella");
    assertThat(second.get("queueNumber").intValue()).isEqualTo(2);

    JsonNode listed = todayForDoctor(doctorA);
    assertThat(listed.get(0).get("visitId").longValue()).isEqualTo(first.get("visitId").longValue());
    assertThat(listed.get(1).get("visitId").longValue()).isEqualTo(second.get("visitId").longValue());
    assertThat(listed.get(0).get("patientName").stringValue()).isEqualTo("Synthetic Alice");
    assertThat(listed.get(0).get("age").intValue()).isEqualTo(32);
    assertThat(listed.get(0).get("mobile").stringValue()).isEqualTo("+000123");
    assertThat(listed.get(0).get("calledAt").isNull()).isTrue();
    assertThat(listed.get(0).get("doneAt").isNull()).isTrue();
    assertThat(listed.toString()).doesNotContain("password", HASH);
  }

  @Test
  void simultaneousFirstAndLaterAllocationsCommitUniqueNumbersWithIndependentDoctorCounters()
      throws Exception {
    var first = overlapRegistrations("SELECT id FROM clinic_private.doctor WHERE id=? FOR UPDATE", "%FOR SHARE%");
    assertThat(first).containsExactlyInAnyOrder(1, 2);
    var later = overlapRegistrations("""
        SELECT last_number FROM clinic_private.queue_day
        WHERE doctor_id=? AND clinic_date=DATE '2099-12-01' FOR UPDATE
        """, "%INSERT INTO clinic_private.queue_day%");
    assertThat(later).containsExactlyInAnyOrder(3, 4);
    assertThat(register(doctorB, "Synthetic other doctor").get("queueNumber").intValue()).isEqualTo(1);
    assertThat(number("""
        SELECT count(*) FROM clinic_private.visit v JOIN clinic_private.visit_details d ON d.visit_id=v.id
        WHERE v.doctor_id=?
        """, doctorA)).isEqualTo(4);
    assertThat(number("SELECT last_number FROM clinic_private.queue_day WHERE doctor_id=?", doctorA)).isEqualTo(4);
  }

  @Test
  void detailsWriteFailureRollsBackTheCounterAndVisit() throws Exception {
    long originalId = register(doctorA, "Synthetic original").get("visitId").longValue();
    execute("REVOKE INSERT ON clinic_private.visit_details FROM clinic_app");
    try {
      var response = send(post(VISITS, desk, registration(doctorA, "Synthetic rollback")));
      error(response, 503, "DATABASE_UNAVAILABLE");
      assertThat(response.body()).doesNotContain("visit_details", "Synthetic rollback");
      assertThat(number("SELECT last_number FROM clinic_private.queue_day WHERE doctor_id=?", doctorA))
          .isEqualTo(1);
      assertThat(number("SELECT count(*) FROM clinic_private.visit WHERE doctor_id=?", doctorA)).isEqualTo(1);
      assertThat(number("""
          SELECT count(*) FROM clinic_private.visit v JOIN clinic_private.visit_details d ON d.visit_id=v.id
          WHERE v.doctor_id=? AND v.id=?
          """, doctorA, originalId)).isEqualTo(1);
      error(send(post(VISITS, desk, registration(doctorB, "Synthetic first rollback"))),
          503, "DATABASE_UNAVAILABLE");
      assertThat(number("SELECT count(*) FROM clinic_private.queue_day WHERE doctor_id=?", doctorB)).isZero();
      assertThat(number("SELECT count(*) FROM clinic_private.visit WHERE doctor_id=?", doctorB)).isZero();
    } finally {
      execute("GRANT INSERT ON clinic_private.visit_details TO clinic_app");
    }
    assertThat(register(doctorA, "Synthetic retry").get("queueNumber").intValue()).isEqualTo(2);
    assertThat(register(doctorB, "Synthetic first retry").get("queueNumber").intValue()).isEqualTo(1);
  }

  @Test
  void queueAndDoneAreScopedToTheAuthenticatedDoctor() throws Exception {
    long own = register(doctorA, "Only Doctor A").get("visitId").longValue();
    long foreign = register(doctorB, "Only Doctor B").get("visitId").longValue();
    JsonNode queue = success(send(get(QUEUE + "?doctorId=" + doctorB, a)), 200, true);
    assertThat(queue.get("current").isNull()).isTrue();
    assertThat(queue.get("waiting").size()).isEqualTo(1);
    assertThat(queue.get("waiting").get(0).get("visitId").longValue()).isEqualTo(own);
    assertThat(queue.toString()).doesNotContain("Only Doctor B", "+000123", "mobile", "password");
    success(send(post(CALL, b, null)), 200, true);
    var before = success(send(get(QUEUE, b)), 200, true);
    var crossed = send(post(done(foreign), a, null));
    error(crossed, 404, "VISIT_NOT_FOUND");
    assertThat(crossed.body()).isEqualTo(send(post(done(Long.MAX_VALUE), a, null)).body());
    assertThat(success(send(get(QUEUE, b)), 200, true)).isEqualTo(before);
    assertThat(success(send(get(QUEUE, a)), 200, true)).isEqualTo(queue);
  }

  @Test
  void callUsesQueueOrderAndDoneRejectsRepeatedAndStaleRequests() throws Exception {
    error(send(post(CALL, a, null)), 409, "QUEUE_EMPTY");
    long first = register(doctorA, "Synthetic first").get("visitId").longValue();
    long second = register(doctorA, "Synthetic second").get("visitId").longValue();
    error(send(post(done(first), a, null)), 409, "INVALID_VISIT_STATE");
    error(send(post(done(0), a, null)), 400, "INVALID_REQUEST");
    error(send(post(QUEUE + "/current/not-a-number/done", a, null)), 400, "INVALID_REQUEST");

    clock.set(START.plusSeconds(1));
    JsonNode called = success(send(post(CALL, a, null)), 200, true);
    assertThat(called.get("visitId").longValue()).isEqualTo(first);
    assertThat(called.get("calledAt").stringValue()).isEqualTo(START.plusSeconds(1).toString());
    assertThat(called.get("doneAt").isNull()).isTrue();
    JsonNode afterCall = success(send(get(QUEUE, a)), 200, true);
    assertThat(afterCall.get("current")).isEqualTo(called);
    assertThat(afterCall.get("waiting").get(0).get("visitId").longValue()).isEqualTo(second);
    error(send(post(CALL, a, null)), 409, "PATIENT_ALREADY_CALLED");

    clock.set(START.plusSeconds(2));
    JsonNode completed = success(send(post(done(first), a, null)), 200, true);
    assertThat(completed.get("state").stringValue()).isEqualTo("DONE");
    assertThat(completed.get("registeredAt")).isEqualTo(called.get("registeredAt"));
    assertThat(completed.get("calledAt")).isEqualTo(called.get("calledAt"));
    assertThat(completed.get("doneAt").stringValue()).isEqualTo(START.plusSeconds(2).toString());
    error(send(post(done(first), a, null)), 409, "INVALID_VISIT_STATE");
    assertThat(success(send(post(CALL, a, null)), 200, true).get("visitId").longValue()).isEqualTo(second);
    error(send(post(done(first), a, null)), 409, "INVALID_VISIT_STATE");
    assertThat(success(send(get(QUEUE, a)), 200, true).get("current").get("visitId").longValue())
        .isEqualTo(second);
    assertThat(todayForDoctor(doctorA).get(0).get("doneAt")).isEqualTo(completed.get("doneAt"));
  }

  @Test
  void simultaneousCallsSerializeForOneDoctorAndAllowAnotherDoctorToProceed() throws Exception {
    long first = register(doctorA, "Synthetic first").get("visitId").longValue();
    register(doctorA, "Synthetic second");
    long other = register(doctorB, "Synthetic independent").get("visitId").longValue();
    try (var lock = holdLock("SELECT id FROM clinic_private.doctor WHERE id=? FOR NO KEY UPDATE")) {
      var left = http.sendAsync(post(CALL, a, null), HttpResponse.BodyHandlers.ofString());
      var right = http.sendAsync(post(CALL, a, null), HttpResponse.BodyHandlers.ofString());
      awaitBlockedStatements("%FOR NO KEY UPDATE%", 2);
      assertThat(success(send(post(CALL, b, null)), 200, true).get("visitId").longValue()).isEqualTo(other);
      assertThat(left.isDone() || right.isDone()).isFalse();
      lock.commit();

      var responses = List.of(left.get(10, TimeUnit.SECONDS), right.get(10, TimeUnit.SECONDS));
      assertThat(responses.stream().map(HttpResponse::statusCode)).containsExactlyInAnyOrder(200, 409);
      assertThat(success(responses.stream().filter(r -> r.statusCode() == 200).findFirst().orElseThrow(),
          200, true).get("visitId").longValue()).isEqualTo(first);
      error(responses.stream().filter(r -> r.statusCode() == 409).findFirst().orElseThrow(),
          409, "PATIENT_ALREADY_CALLED");
    }
    assertThat(number("SELECT count(*) FROM clinic_private.visit WHERE doctor_id=? AND state='CALLED'", doctorA))
        .isEqualTo(1);
  }

  @Test
  void doctorSnapshotShowsOneCommittedVersionAcrossAConcurrentTransition() throws Exception {
    long visit = register(doctorA, "Synthetic snapshot").get("visitId").longValue();
    try (var transaction = holdLock("SELECT id FROM clinic_private.doctor WHERE id=? FOR NO KEY UPDATE");
        var update = transaction.prepareStatement("""
            UPDATE clinic_private.visit SET state='CALLED', called_at=registered_at
            WHERE doctor_id=? AND id=?
            """)) {
      update.setLong(1, doctorA);
      update.setLong(2, visit);
      assertThat(update.executeUpdate()).isEqualTo(1);
      var before = success(send(get(QUEUE, a)), 200, true);
      assertThat(before.get("current").isNull()).isTrue();
      assertThat(before.get("waiting").get(0).get("visitId").longValue()).isEqualTo(visit);
      transaction.commit();
    }
    var after = success(send(get(QUEUE, a)), 200, true);
    assertThat(after.get("current").get("visitId").longValue()).isEqualTo(visit);
    assertThat(after.get("waiting").isEmpty()).isTrue();
  }

  @Test
  void clinicMidnightResetsOnlyTheNewDateCounterAndGuardsBothKindsOfUnfinishedVisit() throws Exception {
    clock.set(Instant.parse("2099-12-01T18:29:59.999999999Z"));
    JsonNode oldWaiting = register(doctorA, "Synthetic earlier waiting");
    JsonNode oldCalled = register(doctorB, "Synthetic earlier called");
    long oldWaitingId = oldWaiting.get("visitId").longValue();
    long oldCalledId = oldCalled.get("visitId").longValue();
    success(send(post(CALL, b, null)), 200, true);
    assertThat(oldWaiting.get("clinicDate").stringValue()).isEqualTo("2099-12-01");
    assertThat(oldWaiting.get("registeredAt").stringValue()).isEqualTo("2099-12-01T18:29:59.999999Z");
    assertThat(todayForDoctor(doctorA).get(0).get("visitId").longValue()).isEqualTo(oldWaitingId);

    clock.set(Instant.parse("2099-12-01T18:30:00Z"));
    JsonNode newVisit = register(doctorA, "Synthetic new day");
    assertThat(newVisit.get("clinicDate").stringValue()).isEqualTo("2099-12-02");
    assertThat(newVisit.get("queueNumber").intValue()).isEqualTo(1);
    assertThat(todayForDoctor(doctorA).size()).isEqualTo(1);
    assertThat(todayForDoctor(doctorA).get(0).get("visitId")).isEqualTo(newVisit.get("visitId"));
    assertThat(todayForDoctor(doctorB).isEmpty()).isTrue();

    error(send(get(QUEUE, a)), 409, "QUEUE_POLICY_PENDING");
    error(send(get(QUEUE, b)), 409, "QUEUE_POLICY_PENDING");
    error(send(post(CALL, a, null)), 409, "QUEUE_POLICY_PENDING");
    error(send(post(CALL, b, null)), 409, "QUEUE_POLICY_PENDING");
    error(send(post(done(oldWaitingId), a, null)), 409, "QUEUE_POLICY_PENDING");
    error(send(post(done(oldCalledId), b, null)), 409, "QUEUE_POLICY_PENDING");
    assertThat(number("""
        SELECT count(*) FROM clinic_private.visit WHERE id=? AND state='WAITING'
        AND called_at IS NULL AND done_at IS NULL
        """, oldWaitingId)).isEqualTo(1);
    assertThat(number("""
        SELECT count(*) FROM clinic_private.visit WHERE id=? AND state='CALLED'
        AND called_at IS NOT NULL AND done_at IS NULL
        """, oldCalledId)).isEqualTo(1);
  }

  @Test
  void aRegistrationBlockedAcrossMidnightKeepsItsCapturedDate() throws Exception {
    clock.set(Instant.parse("2099-12-01T18:29:59Z"));
    try (var lock = holdLock("SELECT id FROM clinic_private.doctor WHERE id=? FOR UPDATE")) {
      var registration = http.sendAsync(post(VISITS, desk, registration(doctorA, "Synthetic held")),
          HttpResponse.BodyHandlers.ofString());
      awaitBlockedStatements("%FOR SHARE%", 1);
      clock.set(Instant.parse("2099-12-01T18:30:00Z"));
      lock.commit();
      var response = success(registration.get(10, TimeUnit.SECONDS), 201, true);
      assertThat(response.get("clinicDate").stringValue()).isEqualTo("2099-12-01");
      assertThat(response.get("registeredAt").stringValue()).isEqualTo("2099-12-01T18:29:59Z");
    }
    assertThat(todayForDoctor(doctorA)).isEmpty();
    assertThat(register(doctorA, "Synthetic following day").get("queueNumber").intValue()).isEqualTo(1);
    error(send(get(QUEUE, a)), 409, "QUEUE_POLICY_PENDING");
  }

  private List<Integer> overlapRegistrations(String lockSql, String blockedQuery) throws Exception {
    try (var lock = holdLock(lockSql)) {
      var first = http.sendAsync(post(VISITS, desk, registration(doctorA, "Synthetic concurrent A")),
          HttpResponse.BodyHandlers.ofString());
      var second = http.sendAsync(post(VISITS, desk, registration(doctorA, "Synthetic concurrent B")),
          HttpResponse.BodyHandlers.ofString());
      awaitBlockedStatements(blockedQuery, 2);
      lock.commit();
      return List.of(success(first.get(10, TimeUnit.SECONDS), 201, true).get("queueNumber").intValue(),
          success(second.get(10, TimeUnit.SECONDS), 201, true).get("queueNumber").intValue());
    }
  }

  private Connection holdLock(String sql) throws Exception {
    Connection connection = DriverManager.getConnection(DATABASE_URL, "postgres", "");
    try {
      connection.setAutoCommit(false);
      try (var statement = connection.prepareStatement(sql)) {
        statement.setLong(1, doctorA);
        try (var rows = statement.executeQuery()) {
          assertThat(rows.next()).isTrue();
        }
      }
      return connection;
    } catch (Exception | AssertionError failure) {
      connection.close();
      throw failure;
    }
  }

  private void awaitBlockedStatements(String queryPattern, long expected) throws Exception {
    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
    do {
      if (number("""
          SELECT count(*) FROM pg_stat_activity
          WHERE datname=current_database() AND usename='clinic_app'
            AND wait_event_type='Lock' AND query LIKE ?
          """, queryPattern) == expected) {
        return;
      }
      Thread.sleep(25);
    } while (System.nanoTime() < deadline);
    throw new AssertionError("Expected " + expected + " clinic_app sessions waiting on " + queryPattern);
  }

  private JsonNode todayForDoctor(long doctorId) throws Exception {
    JsonNode response = success(send(get(TODAY, desk)), 200, true);
    var visits = json.createArrayNode();
    response.get("visits").forEach(visit -> {
      if (visit.get("doctor").get("doctorId").longValue() == doctorId) {
        visits.add(visit);
      }
    });
    return visits;
  }

  private JsonNode register(long doctorId, String name) throws Exception {
    return success(send(post(VISITS, desk, registration(doctorId, name))), 201, true);
  }

  private String registration(long doctorId, String name) {
    return json.writeValueAsString(Map.of("doctorId", doctorId, "patientName", name,
        "age", 32, "mobile", "+000123"));
  }

  private String account(String login, String role, Long doctorId) throws Exception {
    execute("""
        INSERT INTO clinic_private.staff_account(login,password_hash,role,doctor_id)
        VALUES (?,?,?,?)
        """, login, HASH, role, doctorId);
    var body = json.writeValueAsString(Map.of("login", login, "password", PASSWORD));
    return success(send(post("/api/auth/login", null, body)), 200, true).get("accessToken").stringValue();
  }

  private HttpRequest get(String path, String token) {
    return request(path, token).GET().build();
  }

  private HttpRequest post(String path, String token, String body) {
    var request = request(path, token);
    if (body == null) {
      return request.POST(HttpRequest.BodyPublishers.noBody()).build();
    }
    return request.header("Content-Type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(body)).build();
  }

  private HttpRequest.Builder request(String path, String token) {
    var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
        .timeout(Duration.ofSeconds(15));
    if (token != null) {
      request.header("Authorization", "Bearer " + token);
    }
    return request;
  }

  private HttpResponse<String> send(HttpRequest request) throws Exception {
    return http.send(request, HttpResponse.BodyHandlers.ofString());
  }

  private String done(long id) {
    return QUEUE + "/current/" + id + "/done";
  }

  private JsonNode success(HttpResponse<String> response, int status, boolean noStore) {
    assertThat(response.statusCode()).as("HTTP status for %s", response.uri().getPath()).isEqualTo(status);
    if (noStore) {
      assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
    }
    return json.readTree(response.body());
  }

  private void error(HttpResponse<String> response, int status, String code) {
    assertThat(response.statusCode()).as("HTTP status for %s (%s)", response.uri().getPath(), code)
        .isEqualTo(status);
    JsonNode error = json.readTree(response.body());
    assertThat(error.propertyNames()).containsExactlyInAnyOrder("code", "message");
    assertThat(error.get("code").stringValue()).isEqualTo(code);
  }

  private long number(String sql, Object... params) throws Exception {
    try (var connection = DriverManager.getConnection(DATABASE_URL, "postgres", "");
        var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < params.length; i++) {
        statement.setObject(i + 1, params[i]);
      }
      try (var rows = statement.executeQuery()) {
        assertThat(rows.next()).isTrue();
        return rows.getLong(1);
      }
    }
  }

  private void execute(String sql, Object... params) throws Exception {
    try (var connection = DriverManager.getConnection(DATABASE_URL, "postgres", "");
        var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < params.length; i++) {
        statement.setObject(i + 1, params[i]);
      }
      statement.execute();
    }
  }

  @TestConfiguration
  static class TestTimeConfiguration {
    @Bean
    @Primary
    TestClock queueTestClock() {
      return new TestClock();
    }
  }

  static final class TestClock extends Clock {
    private final AtomicReference<Instant> now = new AtomicReference<>(START);

    void set(Instant instant) {
      now.set(instant);
    }

    @Override
    public Instant instant() {
      return now.get();
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      if (!ZoneOffset.UTC.equals(zone)) {
        throw new IllegalArgumentException("Queue test clock uses UTC.");
      }
      return this;
    }
  }
}
