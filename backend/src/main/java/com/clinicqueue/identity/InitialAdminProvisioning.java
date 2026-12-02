package com.clinicqueue.identity;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Map;
import java.util.Properties;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

public final class InitialAdminProvisioning {
  private InitialAdminProvisioning() {}

  public static int run(Map<String, String> environment) {
    String login = environment.get("ADMIN_USERNAME");
    String password = environment.get("ADMIN_PASSWORD");
    String url = environment.get("FLYWAY_URL");
    String databasePassword = environment.get("FLYWAY_PASSWORD");
    if (!validCredentials(login, password) || url == null || !url.startsWith("jdbc:postgresql://")
        || !"clinic_migrator".equals(environment.get("FLYWAY_USER"))
        || databasePassword == null || databasePassword.isBlank()) {
      System.err.println("Admin provisioning requires valid ADMIN_USERNAME, ADMIN_PASSWORD and Flyway connection settings.");
      return 1;
    }
    var properties = new Properties();
    properties.setProperty("user", "clinic_migrator");
    properties.setProperty("password", databasePassword);
    properties.setProperty("connectTimeout", "5");
    properties.setProperty("socketTimeout", "15");
    try (var connection = DriverManager.getConnection(url, properties)) {
      provision(connection, login, password);
      System.out.println("Initial admin provisioning completed.");
      return 0;
    } catch (SQLException | IllegalArgumentException failure) {
      System.err.println("Admin provisioning failed. Check the migration identity, schema, and existing staff accounts.");
      return 1;
    }
  }

  static boolean validCredentials(String login, String password) {
    return login != null && !login.isBlank() && login.length() <= 128 && login.equals(login.strip())
        && login.codePoints().noneMatch(Character::isISOControl)
        && password != null && password.length() >= 12 && new LoginRequest(login, password).isPasswordValid();
  }

  static void provision(Connection connection, String login, String password) throws SQLException {
    if (!validCredentials(login, password)) {
      throw new IllegalArgumentException("Invalid initial admin credentials.");
    }
    connection.setAutoCommit(false);
    try {
      try (var statement = connection.createStatement(); var identity = statement.executeQuery("""
          SELECT session_user = 'clinic_migrator' AND current_user = 'clinic_migrator'
          """)) {
        if (!identity.next() || !identity.getBoolean(1)) {
          throw new SQLException("Invalid provisioning identity.");
        }
      }
      try (var statement = connection.createStatement()) {
        statement.execute("SELECT pg_catalog.pg_advisory_xact_lock(193559, 1)");
      }
      try (var find = connection.prepareStatement("""
          SELECT login, role FROM clinic_private.staff_account WHERE role = 'ADMIN' OR login = ?
          """)) {
        find.setString(1, login);
        try (var rows = find.executeQuery()) {
          if (rows.next()) {
            if (!login.equals(rows.getString("login")) || !"ADMIN".equals(rows.getString("role")) || rows.next()) {
              throw new SQLException("Conflicting staff account.");
            }
            connection.commit();
            return;
          }
        }
      }
      try (var insert = connection.prepareStatement("""
          INSERT INTO clinic_private.staff_account (login, password_hash, role) VALUES (?, ?, 'ADMIN')
          """)) {
        insert.setString(1, login);
        insert.setString(2, new BCryptPasswordEncoder().encode(password));
        insert.executeUpdate();
      }
      connection.commit();
    } catch (SQLException | RuntimeException failure) {
      connection.rollback();
      throw failure;
    }
  }
}
