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
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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
