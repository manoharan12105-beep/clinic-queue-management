package com.clinicqueue.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.JWSObject;
import com.nimbusds.jose.Payload;
import com.nimbusds.jose.crypto.MACSigner;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.SecureRandom;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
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
    "spring.datasource.password=disposable-test",
    "clinic.display.jdbc-url=",
    "clinic.display.password=",
    "clinic.cors.allowed-origins=http://localhost:5173"
})
@Import(StaffSecurityIntegrationTest.TestTimeConfiguration.class)
@EnabledIfEnvironmentVariable(named = "CLINIC_AUTH_TEST_DB_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/clinic_auth_verify")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class StaffSecurityIntegrationTest {
  private static final String DOCTOR = "/api/doctor/queue";
  private static final String FRONT_DESK = "/api/front-desk/doctors";
  private static final String LOGIN = "/api/auth/login";
  private static final String ADMIN = "/api/admin/doctors";
  private static final String ADMIN_LOGIN = "synthetic-initial-admin";
  private static final String ADMIN_PASSWORD = "synthetic-admin-password";
  private static final String PASSWORD = "é".repeat(36);
  private static final String DATABASE_URL = System.getenv("CLINIC_AUTH_TEST_DB_URL");
  private static final byte[] KEY = new SecureRandom().generateSeed(32);
  private static final Instant QUEUE_TIME = Instant.parse("2099-12-01T09:00:00Z");

  @Autowired
  private ObjectMapper json;

  @LocalServerPort
  private int port;

  private final HttpClient http = HttpClient.newHttpClient();
  private final BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder();
  private long doctorA;
  private long doctorB;
  private long spareDoctor;
  private long staffA;
  private long frontDesk;
  private String hash;

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", () -> DATABASE_URL);
    registry.add("clinic.auth.jwt-secret-base64", () -> Base64.getEncoder().encodeToString(KEY));
  }

  @BeforeAll
  void seedAccounts() throws Exception {
    assertThat(InitialAdminProvisioning.run(provisioningEnv(ADMIN_LOGIN, ADMIN_PASSWORD))).isZero();
    doctorA = insert("INSERT INTO clinic_private.doctor (display_label) VALUES (?) RETURNING id", "Synthetic A");
    doctorB = insert("INSERT INTO clinic_private.doctor (display_label) VALUES (?) RETURNING id", "Synthetic B");
    spareDoctor = insert("INSERT INTO clinic_private.doctor (display_label) VALUES (?) RETURNING id", "Synthetic spare");
    hash = bcrypt.encode(PASSWORD);
    staffA = addAccount("doctor-a", "DOCTOR", doctorA);
    addAccount("doctor-b", "DOCTOR", doctorB);
    frontDesk = addAccount("desk", "FRONT_DESK", null);
    var registeredAt = QUEUE_TIME.atOffset(ZoneOffset.UTC);
    var date = registeredAt.atZoneSameInstant(ZoneId.of("Asia/Kolkata")).toLocalDate();
    for (long doctorId : List.of(doctorA, doctorB, spareDoctor)) {
      update("INSERT INTO clinic_private.queue_day VALUES (?,?,1)", doctorId, date);
      long visitId = insert("""
          INSERT INTO clinic_private.visit (doctor_id, clinic_date, queue_number, state, registered_at)
          VALUES (?,?,1,'WAITING',?) RETURNING id
          """, doctorId, date, registeredAt);
      update("INSERT INTO clinic_private.visit_details VALUES (?,?,20,'+000')",
          visitId, "Synthetic patient for doctor " + doctorId);
    }
  }

  @Test
  void initialAdminProvisioningRejectsInvalidInputAndIsIdempotent() throws Exception {
    assertThat(InitialAdminProvisioning.run(Map.of())).isEqualTo(1);
    assertThat(InitialAdminProvisioning.run(provisioningEnv(ADMIN_LOGIN, "short"))).isEqualTo(1);
    assertThat(InitialAdminProvisioning.run(provisioningEnv("desk", ADMIN_PASSWORD))).isEqualTo(1);
    assertThat(InitialAdminProvisioning.run(provisioningEnv("second-admin", ADMIN_PASSWORD))).isEqualTo(1);
    assertThat(InitialAdminProvisioning.run(provisioningEnv(ADMIN_LOGIN, "another-synthetic-password"))).isZero();
    assertThat(insert("SELECT count(*) FROM clinic_private.staff_account WHERE role='ADMIN'")).isEqualTo(1);
    error(login(ADMIN_LOGIN, "another-synthetic-password"), 401, "INVALID_CREDENTIALS");
    var adminClaims = claims(adminToken());
    assertThat(adminClaims.get("role").stringValue()).isEqualTo("ADMIN");
    assertThat(adminClaims.has("doctor_id")).isFalse();
    try (var connection = DriverManager.getConnection(DATABASE_URL, "clinic_app", "disposable-test");
        var statement = connection.createStatement()) {
      org.assertj.core.api.Assertions.assertThatThrownBy(() -> statement.executeUpdate("""
          INSERT INTO clinic_private.staff_account (login,password_hash,role) VALUES ('forbidden','placeholder','ADMIN')
          """)).isInstanceOfSatisfying(SQLException.class,
          failure -> assertThat(failure.getSQLState()).isEqualTo("42501"));
    }
  }

  @Test
  void adminEndpointsRequireAdminAndCreateDoctorWithAWorkingAccount() throws Exception {
    var operations = Map.of("GET", ADMIN, "POST", ADMIN, "PATCH", ADMIN + "/" + doctorA + "/status");
    for (var entry : operations.entrySet()) {
      error(http.send(request(entry.getKey(), entry.getValue(), null, null), HttpResponse.BodyHandlers.ofString()),
          401, "UNAUTHORIZED");
      for (String login : List.of("desk", "doctor-a")) {
        error(http.send(request(entry.getKey(), entry.getValue(), token(login), null), HttpResponse.BodyHandlers.ofString()),
            403, "FORBIDDEN");
      }
    }
    String admin = adminToken();
    error(send(FRONT_DESK, admin, null), 403, "FORBIDDEN");
    error(send(DOCTOR, admin, null), 403, "FORBIDDEN");
    long id = createDoctor(admin, "Synthetic managed doctor", "managed-doctor");
    assertThat(login("managed-doctor", ADMIN_PASSWORD).statusCode()).isEqualTo(200);
    var details = json.readTree(send(ADMIN + "/" + id, admin, null).body());
    assertThat(details.propertyNames()).containsExactlyInAnyOrder("doctorId", "displayLabel", "login", "active");
    assertThat(details.get("active").booleanValue()).isTrue();
    assertThat(json.readTree(send(ADMIN, admin, null).body()).valueStream()
        .anyMatch(doctor -> doctor.get("doctorId").asLong() == id)).isTrue();
    var renamed = adminRequest("PATCH", ADMIN + "/" + id, admin, Map.of("displayLabel", "Renamed managed doctor"));
    assertThat(renamed.statusCode()).isEqualTo(200);
    assertThat(json.readTree(renamed.body()).get("displayLabel").stringValue()).isEqualTo("Renamed managed doctor");
  }

  @Test
  void duplicateAndFailedAccountCreationLeaveNoOrphanDoctors() throws Exception {
    String admin = adminToken();
    error(adminRequest("POST", ADMIN, admin, doctorBody("Synthetic orphan duplicate", "desk")), 409, "DUPLICATE_LOGIN");
    update("ALTER TABLE clinic_private.staff_account ADD CONSTRAINT synthetic_account_failure CHECK (login <> 'forced-failure')");
    try {
      var failure = adminRequest("POST", ADMIN, admin, doctorBody("Synthetic orphan failure", "forced-failure"));
      error(failure, 503, "DATABASE_UNAVAILABLE");
      assertThat(failure.body()).doesNotContain(ADMIN_PASSWORD, "forced-failure");
    } finally {
      update("ALTER TABLE clinic_private.staff_account DROP CONSTRAINT synthetic_account_failure");
    }
    assertThat(insert("SELECT count(*) FROM clinic_private.doctor WHERE display_label LIKE 'Synthetic orphan%'" )).isZero();
  }

  @Test
  void deactivationPreservesHistoryAndPermanentlyInvalidatesOlderDoctorTokens() throws Exception {
    String admin = adminToken();
    String desk = token("desk");
    long id = createDoctor(admin, "Synthetic lifecycle doctor", "lifecycle-doctor");
    String original = json.readTree(login("lifecycle-doctor", ADMIN_PASSWORD).body()).get("accessToken").stringValue();
    String status = ADMIN + "/" + id + "/status";
    String visits = "/api/front-desk/visits";
    for (int number = 1; number <= 2; number++) {
      var visit = adminRequest("POST", visits, desk, registration(id));
      assertThat(visit.statusCode()).isEqualTo(201);
      long visitId = json.readTree(visit.body()).get("visitId").longValue();
      error(adminRequest("PATCH", status, admin, Map.of("active", false)), 409, "DOCTOR_HAS_UNFINISHED_VISITS");
      assertThat(adminRequest("POST", DOCTOR + "/call-next", original, null).statusCode()).isEqualTo(200);
      error(adminRequest("PATCH", status, admin, Map.of("active", false)), 409, "DOCTOR_HAS_UNFINISHED_VISITS");
      assertThat(adminRequest("POST", DOCTOR + "/current/" + visitId + "/done", original, null).statusCode()).isEqualTo(200);
    }
    assertThat(adminRequest("PATCH", status, admin, Map.of("active", false)).statusCode()).isEqualTo(200);
    error(login("lifecycle-doctor", ADMIN_PASSWORD), 401, "INVALID_CREDENTIALS");
    error(send(DOCTOR, original, null), 401, "UNAUTHORIZED");
    error(adminRequest("POST", visits, desk, registration(id)), 404, "DOCTOR_NOT_FOUND");
    assertThat(json.readTree(send(FRONT_DESK, desk, null).body()).valueStream()
        .noneMatch(doctor -> doctor.get("doctorId").longValue() == id)).isTrue();
    String history = ADMIN + "/" + id + "/visit-history?from=2099-12-01&to=2099-12-01&size=1";
    var first = json.readTree(send(history, admin, null).body());
    var second = json.readTree(send(history + "&page=1", admin, null).body());
    assertThat(first.get("hasNext").booleanValue()).isTrue();
    assertThat(second.get("hasNext").booleanValue()).isFalse();
    assertThat(first.get("visits").get(0).propertyNames())
        .containsExactlyInAnyOrder("clinicDate", "queueNumber", "state", "registeredAt", "calledAt", "doneAt");
    assertThat(first.get("visits").get(0).get("queueNumber").intValue()).isEqualTo(2);
    assertThat(second.get("visits").get(0).get("state").stringValue()).isEqualTo("DONE");
    error(send(ADMIN + "/" + id + "/visit-history?from=2099-01-01&to=2099-12-31", admin, null), 400, "INVALID_REQUEST");
    assertThat(adminRequest("PATCH", status, admin, Map.of("active", true)).statusCode()).isEqualTo(200);
    error(send(DOCTOR, original, null), 401, "UNAUTHORIZED");
    var renewed = login("lifecycle-doctor", ADMIN_PASSWORD);
    assertThat(renewed.statusCode()).isEqualTo(200);
    assertThat(send(DOCTOR, json.readTree(renewed.body()).get("accessToken").stringValue(), null).statusCode()).isEqualTo(200);
  }

  @Test
  void concurrentRegistrationAndDeactivationDoNotStrandVisits() throws Exception {
    String admin = adminToken();
    String desk = token("desk");
    long id = createDoctor(admin, "Synthetic concurrent status", "concurrent-status-doctor");
    try (var gate = DriverManager.getConnection(DATABASE_URL, "postgres", "");
        var statement = gate.prepareStatement("SELECT id FROM clinic_private.doctor WHERE id=? FOR UPDATE")) {
      gate.setAutoCommit(false);
      statement.setLong(1, id);
      statement.executeQuery().close();
      var registering = http.sendAsync(request("POST", "/api/front-desk/visits", desk, registration(id)),
          HttpResponse.BodyHandlers.ofString());
      var deactivating = http.sendAsync(request("PATCH", ADMIN + "/" + id + "/status", admin, Map.of("active", false)),
          HttpResponse.BodyHandlers.ofString());
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(6);
      long waiting;
      do {
        waiting = insert("""
            SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND usename='clinic_app'
              AND wait_event_type='Lock' AND (query LIKE '%FOR SHARE%' OR query LIKE '%FOR NO KEY UPDATE%')
            """);
        if (waiting < 2) Thread.sleep(25);
      } while (waiting < 2 && System.nanoTime() < deadline);
      assertThat(waiting).isEqualTo(2);
      gate.commit();
      var registration = registering.get(10, TimeUnit.SECONDS);
      var deactivation = deactivating.get(10, TimeUnit.SECONDS);
      if (registration.statusCode() == 201) {
        error(deactivation, 409, "DOCTOR_HAS_UNFINISHED_VISITS");
        assertThat(insert("SELECT count(*) FROM clinic_private.doctor WHERE id=? AND active", id)).isEqualTo(1);
      } else {
        error(registration, 404, "DOCTOR_NOT_FOUND");
        assertThat(deactivation.statusCode()).isEqualTo(200);
        assertThat(insert("SELECT count(*) FROM clinic_private.visit WHERE doctor_id=?", id)).isZero();
      }
    }
  }

  private Map<String, String> provisioningEnv(String login, String password) {
    return Map.of("ADMIN_USERNAME", login, "ADMIN_PASSWORD", password, "FLYWAY_URL", DATABASE_URL,
        "FLYWAY_USER", "clinic_migrator", "FLYWAY_PASSWORD", "disposable-test");
  }

  private String adminToken() throws Exception {
    var response = login(ADMIN_LOGIN, ADMIN_PASSWORD);
    assertThat(response.statusCode()).isEqualTo(200);
    return json.readTree(response.body()).get("accessToken").stringValue();
  }

  private long createDoctor(String admin, String label, String login) throws Exception {
    var response = adminRequest("POST", ADMIN, admin, doctorBody(label, login));
    assertThat(response.statusCode()).isEqualTo(201);
    return json.readTree(response.body()).get("doctorId").asLong();
  }

  private Map<String, Object> doctorBody(String label, String login) {
    return Map.of("displayLabel", label, "login", login, "password", ADMIN_PASSWORD);
  }

  private Map<String, Object> registration(long id) {
    return Map.of("doctorId", id, "patientName", "Synthetic private fixture", "mobile", "+000", "age", 21);
  }

  private HttpResponse<String> adminRequest(String method, String path, String bearer, Map<String, Object> body) throws Exception {
    return http.send(request(method, path, bearer, body), HttpResponse.BodyHandlers.ofString());
  }

  private HttpRequest request(String method, String path, String bearer, Map<String, Object> body) throws Exception {
    var request = HttpRequest.newBuilder(uri(path));
    if (bearer != null) request.header("Authorization", "Bearer " + bearer);
    if (body != null) request.header("Content-Type", "application/json");
    return request.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
        : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build();
  }

  @Test
  void loginVerifiesBcryptAndReturnsOnlyThePublicDto() throws Exception {
    assertThat(bcrypt.matches(PASSWORD, hash)).isTrue();
    assertThat(bcrypt.matches("different-password", hash)).isFalse();
    var response = login("doctor-a", PASSWORD);
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
    assertThat(response.headers().firstValue("Set-Cookie")).isEmpty();
    JsonNode dto = json.readTree(response.body());
    assertThat(dto.propertyNames()).containsExactlyInAnyOrder("accessToken", "tokenType", "expiresIn", "role");
    assertThat(dto.get("tokenType").stringValue()).isEqualTo("Bearer");
    assertThat(dto.get("expiresIn").intValue()).isEqualTo(900);
    assertThat(dto.get("role").stringValue()).isEqualTo("DOCTOR");
    JsonNode claims = claims(dto.get("accessToken").stringValue());
    assertThat(claims.propertyNames()).containsExactlyInAnyOrder("sub", "iat", "exp", "iss", "aud", "role", "doctor_id");
    assertThat(claims.get("sub").stringValue()).isEqualTo(Long.toString(staffA));
    assertThat(claims.get("doctor_id").longValue()).isEqualTo(doctorA);
    assertThat(response.body()).doesNotContain(PASSWORD, hash);
    assertThat(claims(token("desk")).has("doctor_id")).isFalse();
  }

  @Test
  void invalidLoginIsGenericAndOverlongPasswordsAreRejected() throws Exception {
    var wrong = login("doctor-a", "wrong-password");
    var unknown = login("unknown-staff", PASSWORD);
    error(wrong, 401, "INVALID_CREDENTIALS");
    error(unknown, 401, "INVALID_CREDENTIALS");
    assertThat(wrong.body()).isEqualTo(unknown.body()).doesNotContain("doctor-a", hash, "wrong-password");
    error(login("doctor-a", PASSWORD + "x"), 400, "INVALID_REQUEST");
    error(login("doctor-a", "a".repeat(73)), 400, "INVALID_REQUEST");
    error(send(LOGIN, null, "{"), 400, "INVALID_REQUEST");
    error(send(LOGIN, null, "{\"login\":\"doctor-a\"}"), 400, "INVALID_REQUEST");
    error(send(LOGIN, null, "{\"login\":\"doctor-a\",\"password\":\"\\uD800\"}"),
        400, "INVALID_REQUEST");
  }

  @Test
  void bearerFilterRejectsMissingMalformedExpiredAndWrongSignatureTokens() throws Exception {
    var missing = send(DOCTOR, null, null);
    error(missing, 401, "UNAUTHORIZED");
    assertThat(missing.headers().firstValue("WWW-Authenticate")).contains("Bearer");
    error(send(DOCTOR, "not-a-jwt", null), 401, "UNAUTHORIZED");
    error(send(DOCTOR, "contains invalid whitespace", null), 401, "UNAUTHORIZED");
    var expired = validDoctorClaims();
    expired.put("iat", Instant.now().minusSeconds(100).getEpochSecond());
    expired.put("exp", Instant.now().minusSeconds(10).getEpochSecond());
    error(send(DOCTOR, sign(expired, KEY), null), 401, "UNAUTHORIZED");
    error(send(DOCTOR, sign(validDoctorClaims(), new SecureRandom().generateSeed(32)), null),
        401, "UNAUTHORIZED");
  }

  @Test
  void requiredClaimsAndDoctorRoleConsistencyAreEnforced() throws Exception {
    for (String required : List.of("sub", "iss", "aud", "iat", "exp", "role", "doctor_id")) {
      var claims = validDoctorClaims();
      claims.remove(required);
      error(send(DOCTOR, sign(claims, KEY), null), 401, "UNAUTHORIZED");
    }
    invalidClaim("iss", "other-issuer");
    invalidClaim("aud", List.of("other-api"));
    invalidClaim("sub", "doctor-a");
    invalidClaim("sub", staffA);
    invalidClaim("sub", "9999999999999999999");
    invalidClaim("sub", Long.toString(frontDesk));
    invalidClaim("doctor_id", 0);
    invalidClaim("doctor_id", doctorB);
    invalidClaim("doctor_id", Long.toString(doctorA));
    invalidClaim("role", "ADMIN");
    invalidClaim("role", "FRONT_DESK");
    var deskClaims = validDoctorClaims();
    deskClaims.put("sub", Long.toString(frontDesk));
    deskClaims.put("role", "FRONT_DESK");
    deskClaims.put("doctor_id", null);
    error(send(FRONT_DESK, sign(deskClaims, KEY), null), 401, "UNAUTHORIZED");
  }

  @Test
  void routesUseRolesAndDoctorIdentityFromThePrincipal() throws Exception {
    String a = token("doctor-a");
    String b = token("doctor-b");
    String desk = token("desk");
    error(send(FRONT_DESK, a, null), 403, "FORBIDDEN");
    error(send(DOCTOR, desk, null), 403, "FORBIDDEN");
    error(send("/api/public/display", desk, null), 403, "FORBIDDEN");
    error(send(DOCTOR, null, null), 401, "UNAUTHORIZED");
    error(send(LOGIN, desk, null), 403, "FORBIDDEN");
    assertThat(send(FRONT_DESK, desk, null).statusCode()).isEqualTo(200);
    assertDoctor(send(DOCTOR + "?doctorId=" + doctorB, a, null), doctorA);
    assertDoctor(send(DOCTOR + "?doctorId=" + doctorA, b, null), doctorB);
  }

  @Test
  void existingTokensAreRejectedAfterAccountDeletionRoleChangeOrReassignment() throws Exception {
    String a = token("doctor-a");
    try {
      update("UPDATE clinic_private.staff_account SET doctor_id=? WHERE id=?", spareDoctor, staffA);
      error(send(DOCTOR, a, null), 401, "UNAUTHORIZED");
      assertDoctor(send(DOCTOR, token("doctor-a"), null), spareDoctor);
      update("UPDATE clinic_private.staff_account SET role='FRONT_DESK', doctor_id=NULL WHERE id=?", staffA);
      error(send(DOCTOR, a, null), 401, "UNAUTHORIZED");
      assertThat(send(FRONT_DESK, token("doctor-a"), null).statusCode()).isEqualTo(200);
    } finally {
      update("UPDATE clinic_private.staff_account SET role='DOCTOR', doctor_id=? WHERE id=?", doctorA, staffA);
    }
    assertDoctor(send(DOCTOR, a, null), doctorA);
    long deleted = addAccount("deleted-staff", "FRONT_DESK", null);
    String deletedToken = token("deleted-staff");
    update("DELETE FROM clinic_private.staff_account WHERE id=?", deleted);
    error(send(FRONT_DESK, deletedToken, null), 401, "UNAUTHORIZED");
  }

  @Test
  void passwordChangesDoNotRevokeAnOtherwiseMatchingToken() throws Exception {
    String desk = token("desk");
    try {
      update("UPDATE clinic_private.staff_account SET password_hash=? WHERE id=?",
          bcrypt.encode("new-test-password"), frontDesk);
      error(login("desk", PASSWORD), 401, "INVALID_CREDENTIALS");
      assertThat(send(FRONT_DESK, desk, null).statusCode()).isEqualTo(200);
    } finally {
      update("UPDATE clinic_private.staff_account SET password_hash=? WHERE id=?", hash, frontDesk);
    }
  }

  @Test
  void healthStaysAnonymousAndDatabaseFailuresReturnSafeErrors() throws Exception {
    var healthy = send("/api/health", "malformed", null);
    assertThat(healthy.statusCode()).isEqualTo(200);
    assertThat(healthy.body()).isEqualTo("{\"status\":\"UP\"}");
    var unconfiguredBoard = send("/api/public/queue", null, null);
    error(unconfiguredBoard, 503, "DISPLAY_UNAVAILABLE");
    assertThat(unconfiguredBoard.headers().firstValue("Cache-Control")).contains("no-store");
    String desk = token("desk");
    update("REVOKE CONNECT ON DATABASE clinic_auth_verify FROM clinic_app");
    try {
      update("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename='clinic_app' AND datname=current_database()");
      error(send("/api/health", null, null), 503, "DATABASE_UNAVAILABLE");
      error(login("desk", PASSWORD), 503, "DATABASE_UNAVAILABLE");
      error(send(FRONT_DESK, desk, null), 503, "DATABASE_UNAVAILABLE");
    } finally {
      update("GRANT CONNECT ON DATABASE clinic_auth_verify TO clinic_app");
    }
  }

  @Test
  void corsAllowsTheConfiguredLoginOrigin() throws Exception {
    var request = HttpRequest.newBuilder(uri(LOGIN))
        .header("Origin", "http://localhost:5173")
        .header("Access-Control-Request-Method", "POST")
        .header("Access-Control-Request-Headers", "Content-Type")
        .method("OPTIONS", HttpRequest.BodyPublishers.noBody()).build();
    var response = http.send(request, HttpResponse.BodyHandlers.ofString());
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Access-Control-Allow-Origin")).contains("http://localhost:5173");
  }

  private void assertDoctor(HttpResponse<String> response, long id) {
    assertThat(response.statusCode()).isEqualTo(200);
    var waiting = json.readTree(response.body()).get("waiting");
    assertThat(waiting.size()).isEqualTo(1);
    assertThat(waiting.get(0).get("patientName").stringValue()).isEqualTo("Synthetic patient for doctor " + id);
  }

  private void invalidClaim(String name, Object value) throws Exception {
    var claims = validDoctorClaims();
    claims.put(name, value);
    error(send(DOCTOR, sign(claims, KEY), null), 401, "UNAUTHORIZED");
  }

  private Map<String, Object> validDoctorClaims() {
    long now = Instant.now().getEpochSecond();
    return new LinkedHashMap<>(Map.of(
        "sub", Long.toString(staffA), "iss", StaffJwtTokens.ISSUER, "aud", List.of(StaffJwtTokens.AUDIENCE),
        "iat", now, "exp", now + 900, "role", "DOCTOR", "doctor_id", doctorA));
  }

  private String sign(Map<String, Object> claims, byte[] key) throws Exception {
    var token = new JWSObject(new JWSHeader(JWSAlgorithm.HS256), new Payload(json.writeValueAsString(claims)));
    token.sign(new MACSigner(key));
    return token.serialize();
  }

  private JsonNode claims(String token) throws Exception {
    return json.readTree(JWSObject.parse(token).getPayload().toString());
  }

  private HttpResponse<String> login(String login, String password) throws Exception {
    return send(LOGIN, null, json.writeValueAsString(Map.of("login", login, "password", password)));
  }

  private String token(String login) throws Exception {
    var response = login(login, PASSWORD);
    assertThat(response.statusCode()).isEqualTo(200);
    return json.readTree(response.body()).get("accessToken").stringValue();
  }

  private URI uri(String path) {
    return URI.create("http://127.0.0.1:" + port + path);
  }

  private HttpResponse<String> send(String path, String token, String body) throws Exception {
    var request = HttpRequest.newBuilder(uri(path));
    if (token != null) {
      request.header("Authorization", "Bearer " + token);
    }
    if (body != null) {
      request.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body));
    }
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }

  private void error(HttpResponse<String> response, int status, String code) {
    assertThat(response.statusCode()).isEqualTo(status);
    var body = json.readTree(response.body());
    assertThat(body.propertyNames()).containsExactlyInAnyOrder("code", "message");
    assertThat(body.get("code").stringValue()).isEqualTo(code);
  }

  private long addAccount(String login, String role, Long doctor) throws Exception {
    return insert("""
        INSERT INTO clinic_private.staff_account (login,password_hash,role,doctor_id)
        VALUES (?,?,?,?) RETURNING id
        """, login, hash, role, doctor);
  }

  private long insert(String sql, Object... parameters) throws Exception {
    try (var connection = DriverManager.getConnection(DATABASE_URL, "postgres", "");
        var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < parameters.length; i++) {
        statement.setObject(i + 1, parameters[i]);
      }
      try (var result = statement.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }

  private void update(String sql, Object... parameters) throws Exception {
    try (var connection = DriverManager.getConnection(DATABASE_URL, "postgres", "");
        var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < parameters.length; i++) {
        statement.setObject(i + 1, parameters[i]);
      }
      statement.execute();
    }
  }

  @TestConfiguration
  static class TestTimeConfiguration {
    @Bean
    @Primary
    Clock fixedQueueClock() {
      return Clock.fixed(QUEUE_TIME, ZoneOffset.UTC);
    }
  }
}
