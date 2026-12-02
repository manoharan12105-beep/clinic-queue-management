package com.clinicqueue.display;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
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
    "spring.datasource.password=disposable-test",
    "clinic.cors.allowed-origins=http://localhost:5173"
})
@EnabledIfEnvironmentVariable(named = "CLINIC_AUTH_TEST_DB_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/clinic_auth_verify")
@EnabledIfEnvironmentVariable(named = "CLINIC_DISPLAY_TEST_PASSWORD", matches = ".+")
class DisplayQueueIntegrationTest {
  private static final String DB_URL = System.getenv("CLINIC_AUTH_TEST_DB_URL");
  private static final String READER_PASSWORD = System.getenv("CLINIC_DISPLAY_TEST_PASSWORD");
  private static final String JWT_KEY =
      Base64.getEncoder().encodeToString(new SecureRandom().generateSeed(32));
  private static final String BOARD = "/api/public/queue";
  private static final ZoneId CLINIC_ZONE = ZoneId.of("Asia/Kolkata");

  @LocalServerPort
  private int port;

  @Autowired
  private ObjectMapper json;

  private final HttpClient http = HttpClient.newHttpClient();
  private final List<Long> doctors = new ArrayList<>();

  @DynamicPropertySource
  static void settings(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", () -> DB_URL);
    registry.add("clinic.auth.jwt-secret-base64", () -> JWT_KEY);
    registry.add("clinic.display.jdbc-url", () -> DB_URL);
    registry.add("clinic.display.password", () -> READER_PASSWORD);
  }

  @AfterEach
  void removeFixtures() throws Exception {
    for (long id : doctors) {
      execute("DELETE FROM clinic_private.staff_account WHERE doctor_id=?", id);
      execute("DELETE FROM clinic_private.visit_details WHERE visit_id IN "
          + "(SELECT id FROM clinic_private.visit WHERE doctor_id=?)", id);
      execute("DELETE FROM clinic_private.visit WHERE doctor_id=?", id);
      execute("DELETE FROM clinic_private.queue_day WHERE doctor_id=?", id);
      execute("DELETE FROM clinic_private.doctor WHERE id=?", id);
    }
  }

  @Test
  void anonymousBoardShowsAllDoctorsWithOnlyThePublicProjection() throws Exception {
    long active = doctor("Display active");
    long empty = doctor("Display empty");
    long waiting = doctor("Display waiting only");
    var date = today();
    execute("""
        INSERT INTO clinic_private.staff_account(login, password_hash, role, doctor_id)
        VALUES ('private-staff-login','private-password-hash','DOCTOR',?)
        """, active);
    long current = visit(active, date, 7);
    call(current);
    for (int number : List.of(12, 11, 8, 10, 9)) {
      visit(active, date, number);
    }
    visit(waiting, date, 1);

    var response = request("GET", BOARD, null);
    var board = success(response);
    assertThat(board.propertyNames()).containsExactly("doctors");
    board.get("doctors").forEach(doctor -> assertThat(doctor.propertyNames()).containsExactlyInAnyOrder(
        "doctorId", "doctorLabel", "currentNumber", "upcomingNumbers"));
    try (var connection = admin();
        var statement = connection.createStatement();
        var rows = statement.executeQuery("SELECT id FROM clinic_private.doctor ORDER BY id")) {
      var ids = new ArrayList<Long>();
      while (rows.next()) {
        ids.add(rows.getLong(1));
      }
      assertThat(board.get("doctors").valueStream().map(row -> row.get("doctorId").longValue()))
          .containsExactlyElementsOf(ids);
    }

    var row = doctorRow(board, active);
    assertThat(row.get("doctorLabel").stringValue()).isEqualTo("Display active");
    assertThat(row.get("currentNumber").intValue()).isEqualTo(7);
    assertThat(row.get("upcomingNumbers").valueStream().map(JsonNode::intValue))
        .containsExactly(8, 9, 10);
    assertThat(doctorRow(board, empty).get("currentNumber").isNull()).isTrue();
    assertThat(doctorRow(board, empty).get("upcomingNumbers").isArray()).isTrue();
    assertThat(doctorRow(board, empty).get("upcomingNumbers").isEmpty()).isTrue();
    assertThat(doctorRow(board, waiting).get("currentNumber").isNull()).isTrue();
    assertThat(doctorRow(board, waiting).get("upcomingNumbers").get(0).intValue()).isEqualTo(1);
    assertThat(response.body()).doesNotContain(
        "private-patient-name", "+000555331", "private-staff-login", "private-password-hash",
        "patientName", "age", "mobile", "jwt", "registeredAt");

    assertThat(success(request("GET", BOARD, "Bearer malformed token"))).isEqualTo(board);
    for (String method : List.of("POST", "PUT", "HEAD", "DELETE", "OPTIONS")) {
      var denied = request(method, BOARD, null);
      assertThat(denied.statusCode()).isEqualTo(401);
      assertThat(denied.headers().firstValue("Cache-Control")).contains("no-store");
    }
    assertThat(request("GET", BOARD + "/extra", null).statusCode()).isEqualTo(401);
    assertThat(request("GET", "/api/public/display", null).statusCode()).isEqualTo(401);
    var crossOrigin = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + BOARD))
        .header("Origin", "https://unlisted.example").GET().build();
    var deniedOrigin = http.send(crossOrigin, HttpResponse.BodyHandlers.ofString());
    assertThat(deniedOrigin.statusCode()).isEqualTo(403);
    assertThat(deniedOrigin.headers().firstValue("Cache-Control").orElseThrow()).contains("no-store");
  }

  @Test
  void inactiveDoctorsAreExcludedWithoutExpandingPublicGrants() throws Exception {
    long active = doctor("Synthetic active admin fixture");
    long inactive = doctor("Synthetic inactive admin fixture");
    execute("UPDATE clinic_private.doctor SET active=false WHERE id=?", inactive);
    JsonNode board = success(request("GET", "/api/public/queue", null));
    assertThat(doctorRow(board, active).propertyNames())
        .containsExactlyInAnyOrder("doctorId", "doctorLabel", "currentNumber", "upcomingNumbers");
    assertThat(board.get("doctors").valueStream().noneMatch(row -> row.get("doctorId").longValue() == inactive)).isTrue();
    try (var connection = reader()) {
      denied(connection, "SELECT clinic_private.create_doctor_account('Forbidden','forbidden','not-a-hash')");
    }
  }

  @Test
  void readerUsesEffectiveRestrictedPrivilegesAndMigrationGrantsAreGone() throws Exception {
    long empty = doctor("ACL check");
    try (var connection = reader()) {
      assertThat(scalar(connection, "SELECT session_user || ':' || current_user"))
          .isEqualTo("display_reader:display_reader");
      assertThat(scalar(connection, """
          SELECT upcoming_numbers IS NOT NULL AND cardinality(upcoming_numbers)=0
          FROM display.queue_board WHERE doctor_id=?
          """, empty)).isEqualTo(true);
      for (String table : List.of("doctor", "visit", "visit_details", "staff_account", "queue_day")) {
        denied(connection, "SELECT * FROM clinic_private." + table);
      }
      denied(connection, "UPDATE clinic_private.visit SET state='DONE'");
      denied(connection, "UPDATE display.queue_board SET doctor_label='Forbidden'", "55000");
      denied(connection, "CREATE TABLE display.forbidden(id integer)");
      denied(connection, "CREATE TEMP TABLE forbidden(id integer)");
      denied(connection, "SELECT * FROM clinic_migrations.flyway_schema_history");
      for (String role : List.of("clinic_app", "display_view_owner", "clinic_migrator", "postgres")) {
        denied(connection, "SET ROLE " + role);
      }
    }
    try (var connection = admin()) {
      assertThat(scalar(connection, """
          SELECT relowner::regrole::text FROM pg_class WHERE oid='display.queue_board'::regclass
          """)).isEqualTo("display_view_owner");
      assertThat(scalar(connection, """
          SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb
            AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit
          FROM pg_roles WHERE rolname='display_view_owner'
          """)).isEqualTo(true);
      assertThat(scalar(connection, """
          SELECT NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb
            AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit
          FROM pg_roles WHERE rolname='display_reader'
          """)).isEqualTo(true);
      assertThat(scalar(connection, """
          SELECT NOT pg_has_role('clinic_migrator','display_view_owner','SET')
            AND NOT pg_has_role('clinic_migrator','display_view_owner','MEMBER')
            AND NOT has_schema_privilege('display_view_owner','display','CREATE')
            AND NOT has_schema_privilege('display_reader','clinic_private','USAGE')
            AND NOT has_schema_privilege('display_reader','public','USAGE')
            AND NOT has_table_privilege('display_reader','display.queue_board','SELECT WITH GRANT OPTION')
            AND NOT has_table_privilege('display_reader','display.queue_board','INSERT, UPDATE, DELETE')
            AND NOT has_table_privilege('clinic_app','display.queue_board','SELECT')
            AND NOT has_function_privilege(
              'display_reader','clinic_private.enforce_visit_lifecycle()','EXECUTE')
          """)).isEqualTo(true);
      assertThat(scalar(connection, """
          SELECT count(*) FROM pg_auth_members
          WHERE member IN ('display_view_owner'::regrole, 'display_reader'::regrole)
          """)).isEqualTo(0L);
      try (var statement = connection.createStatement()) {
        statement.execute("SET ROLE display_view_owner");
      }
      denied(connection, "SELECT * FROM clinic_private.visit_details");
      denied(connection, "SELECT password_hash FROM clinic_private.staff_account");
      denied(connection, "SELECT registered_at FROM clinic_private.visit");
    }
  }

  @Test
  void eitherEarlierUnfinishedStateSuppressesTheEntireBoard() throws Exception {
    long old = doctor("Earlier queue");
    long active = doctor("Other doctor");
    var date = today();
    long older = visit(old, date.minusDays(1), 87);
    visit(active, date, 1);
    for (String state : List.of("WAITING", "CALLED")) {
      if (state.equals("CALLED")) {
        call(older);
      }
      assertError(request("GET", BOARD, null), 409, "QUEUE_POLICY_PENDING");
      try (var connection = reader()) {
        assertThat(scalar(connection, """
            SELECT bool_and(current_number IS NULL AND upcoming_numbers IS NULL)
            FROM display.queue_board
            """)).isEqualTo(true);
      }
      try (var connection = admin()) {
        assertThat(scalar(connection, "SELECT state FROM clinic_private.visit WHERE id=?", older))
            .isEqualTo(state);
      }
    }
    execute("UPDATE clinic_private.visit SET state='DONE', done_at=called_at WHERE id=?", older);
    assertThat(doctorRow(success(request("GET", BOARD, null)), active).get("upcomingNumbers").size())
        .isEqualTo(1);
  }

  @Test
  void missingViewGrantAndDisconnectedReaderFailClosedWhileStaffDatabaseStaysUp() throws Exception {
    execute("REVOKE SELECT ON display.queue_board FROM display_reader");
    try {
      assertError(request("GET", BOARD, null), 503, "DISPLAY_UNAVAILABLE");
      assertThat(request("GET", "/api/health", null).statusCode()).isEqualTo(200);
    } finally {
      execute("GRANT SELECT ON display.queue_board TO display_reader");
    }

    execute("ALTER ROLE display_reader NOLOGIN");
    try {
      execute("""
          SELECT pg_terminate_backend(pid) FROM pg_stat_activity
          WHERE usename='display_reader' AND datname=current_database()
          """);
      assertError(request("GET", BOARD, null), 503, "DISPLAY_UNAVAILABLE");
      assertThat(request("GET", "/api/health", null).statusCode()).isEqualTo(200);
    } finally {
      execute("ALTER ROLE display_reader LOGIN");
    }
    assertThat(request("GET", BOARD, null).statusCode()).isEqualTo(200);
  }

  @Test
  void queryTimeoutReturnsSafeError() throws Exception {
    try (var lock = admin(); var statement = lock.createStatement()) {
      lock.setAutoCommit(false);
      statement.execute("LOCK TABLE clinic_private.doctor IN ACCESS EXCLUSIVE MODE");
      assertError(request("GET", BOARD, null), 503, "DISPLAY_UNAVAILABLE");
      lock.rollback();
    }
    assertThat(request("GET", BOARD, null).statusCode()).isEqualTo(200);
  }

  @Test
  void physicalConnectionRejectsWrongSessionUserEvenIfCurrentUserMatches() throws Exception {
    var configuration = new DisplayDataSourceConfiguration();
    for (String suffix : List.of("?user=clinic_app", "?user=postgres&options=-c%20role%3Ddisplay_reader")) {
      try (var control = DriverManager.getConnection(DB_URL + suffix);
          var pool = configuration.displayDataSource(DB_URL + suffix, READER_PASSWORD, "Asia/Kolkata")) {
        assertThat(scalar(control, "SELECT session_user || ':' || current_user"))
            .isIn("clinic_app:clinic_app", "postgres:display_reader");
        assertThatThrownBy(pool::getConnection).isInstanceOf(SQLException.class);
      }
    }
    try (var pool = configuration.displayDataSource(DB_URL, UUID.randomUUID().toString(), "Asia/Kolkata")) {
      assertThatThrownBy(pool::getConnection).isInstanceOf(SQLException.class);
    }
    try (var pool = configuration.displayDataSource(
        "jdbc:postgresql://127.0.0.1:invalid/clinic_auth_verify", READER_PASSWORD, "Asia/Kolkata")) {
      assertThatThrownBy(() -> new DisplayRepository(pool).read()).isInstanceOf(DisplayFailure.class);
    }
  }

  @Test
  void clinicDayUsesKolkataIndependentlyOfTheReaderSessionTimezone() throws Exception {
    long doctor = doctor("Timezone check");
    visit(doctor, today(), 4);
    visit(doctor, today().plusDays(1), 99);
    try (var connection = reader(); var statement = connection.createStatement()) {
      statement.execute("SET TIME ZONE 'Pacific/Honolulu'");
      assertThat(scalar(connection, """
          SELECT (
            ('2099-12-01T18:29:59Z'::timestamptz AT TIME ZONE 'Asia/Kolkata')::date
            || ':' || ('2099-12-01T18:30:00Z'::timestamptz AT TIME ZONE 'Asia/Kolkata')::date
          )
          """)).isEqualTo("2099-12-01:2099-12-02");
      assertThat(scalar(connection,
          "SELECT upcoming_numbers::text FROM display.queue_board WHERE doctor_id=?", doctor))
          .isEqualTo("{4}");
    }
  }

  private LocalDate today() throws Exception {
    try (var connection = admin()) {
      return (LocalDate) scalar(connection, """
          SELECT (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date
          """, LocalDate.class);
    }
  }

  private long doctor(String label) throws Exception {
    try (var connection = admin()) {
      long id = (long) scalar(connection,
          "INSERT INTO clinic_private.doctor(display_label) VALUES (?) RETURNING id", label);
      doctors.add(id);
      return id;
    }
  }

  private long visit(long doctor, LocalDate date, int number) throws Exception {
    execute("""
        INSERT INTO clinic_private.queue_day (doctor_id, clinic_date, last_number)
        VALUES (?,?,?) ON CONFLICT (doctor_id, clinic_date)
        DO UPDATE SET last_number=greatest(queue_day.last_number,EXCLUDED.last_number)
        """, doctor, date, number);
    try (var connection = admin()) {
      long id = (long) scalar(connection, """
          INSERT INTO clinic_private.visit (doctor_id, clinic_date, queue_number, state, registered_at)
          VALUES (?,?,?,'WAITING',?) RETURNING id
          """, doctor, date, number, date.atStartOfDay(CLINIC_ZONE).toOffsetDateTime());
      execute("INSERT INTO clinic_private.visit_details VALUES (?,'private-patient-name',47,'+000555331')", id);
      return id;
    }
  }

  private void call(long visit) throws Exception {
    execute("UPDATE clinic_private.visit SET state='CALLED', called_at=registered_at WHERE id=?", visit);
  }

  private void execute(String sql, Object... parameters) throws Exception {
    try (var connection = admin(); var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < parameters.length; i++) {
        statement.setObject(i + 1, parameters[i]);
      }
      statement.execute();
    }
  }

  private Object scalar(Connection connection, String sql, Object... parameters) throws Exception {
    return scalar(connection, sql, Object.class, parameters);
  }

  private Object scalar(Connection connection, String sql, Class<?> type, Object... parameters) throws Exception {
    try (var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < parameters.length; i++) {
        statement.setObject(i + 1, parameters[i]);
      }
      try (var rows = statement.executeQuery()) {
        assertThat(rows.next()).isTrue();
        return type == Object.class ? rows.getObject(1) : rows.getObject(1, type);
      }
    }
  }

  private void denied(Connection connection, String sql) {
    denied(connection, sql, "42501");
  }

  private void denied(Connection connection, String sql, String sqlState) {
    assertThatThrownBy(() -> {
      try (var statement = connection.createStatement()) {
        statement.execute(sql);
      }
    }).isInstanceOfSatisfying(SQLException.class,
        exception -> assertThat(exception.getSQLState()).isEqualTo(sqlState));
  }

  private Connection admin() throws SQLException {
    return DriverManager.getConnection(DB_URL, "postgres", "");
  }

  private Connection reader() throws SQLException {
    return DriverManager.getConnection(DB_URL, "display_reader", READER_PASSWORD);
  }

  private HttpResponse<String> request(String method, String path, String authorization) throws Exception {
    var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
        .timeout(Duration.ofSeconds(10)).method(method, HttpRequest.BodyPublishers.noBody());
    if (authorization != null) {
      request.header("Authorization", authorization);
    }
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }

  private JsonNode success(HttpResponse<String> response) {
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
    return json.readTree(response.body());
  }

  private JsonNode doctorRow(JsonNode board, long doctorId) {
    return board.get("doctors").valueStream()
        .filter(doctor -> doctor.get("doctorId").longValue() == doctorId).findFirst().orElseThrow();
  }

  private void assertError(HttpResponse<String> response, int status, String code) {
    assertThat(response.statusCode()).isEqualTo(status);
    assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
    var error = json.readTree(response.body());
    assertThat(error.propertyNames()).containsExactlyInAnyOrder("code", "message");
    assertThat(error.get("code").stringValue()).isEqualTo(code);
    assertThat(response.body()).doesNotContain("display_reader", "queue_board", "SQL", "private-patient-name");
  }
}
