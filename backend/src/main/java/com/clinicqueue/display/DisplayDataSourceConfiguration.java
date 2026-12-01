package com.clinicqueue.display;

import com.zaxxer.hikari.HikariDataSource;
import java.sql.DriverManager;
import java.sql.SQLException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.StringUtils;

@Configuration(proxyBeanMethods = false)
class DisplayDataSourceConfiguration {
  private static final Logger LOG = LoggerFactory.getLogger(DisplayDataSourceConfiguration.class);

  @Bean(defaultCandidate = false, destroyMethod = "close")
  @Qualifier("displayDataSource")
  HikariDataSource displayDataSource(
      @Value("${clinic.display.jdbc-url}") String url,
      @Value("${clinic.display.password}") String password,
      @Value("${clinic.timezone}") String clinicZone) {
    var pool = new HikariDataSource();
    pool.setPoolName("clinic-display");
    if (!isPostgresUrl(url) || !StringUtils.hasText(password)
        || !"Asia/Kolkata".equals(clinicZone)) {
      return pool;
    }

    pool.setJdbcUrl(url);
    pool.setUsername("display_reader");
    pool.setPassword(password);
    pool.setReadOnly(true);
    pool.setMaximumPoolSize(2);
    pool.setMinimumIdle(0);
    pool.setConnectionTimeout(2_000);
    pool.setValidationTimeout(1_000);
    pool.setInitializationFailTimeout(-1);
    pool.addDataSourceProperty("connectTimeout", "2");
    pool.addDataSourceProperty("socketTimeout", "3");
    // Query cancellation opens a separate socket, which also needs a short timeout.
    pool.addDataSourceProperty("cancelSignalTimeout", "1");
    pool.setConnectionInitSql("""
        SELECT 1 / CASE
          WHEN session_user = 'display_reader' AND current_user = 'display_reader' THEN 1
          ELSE 0
        END
        """);
    return pool;
  }

  private boolean isPostgresUrl(String url) {
    if (!url.startsWith("jdbc:postgresql:")) {
      return false;
    }
    try {
      DriverManager.getDriver(url);
      return true;
    } catch (SQLException invalidUrl) {
      return false;
    }
  }

  @Bean
  ApplicationRunner probeDisplay(DisplayRepository display) {
    return args -> {
      try {
        display.read();
      } catch (DisplayFailure unavailable) {
        LOG.warn("Public queue display is unavailable at startup.");
      }
    };
  }
}
