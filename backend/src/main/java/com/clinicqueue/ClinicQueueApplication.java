package com.clinicqueue;

import java.util.TimeZone;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;

@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
public class ClinicQueueApplication {
  public static void main(String[] args) {
    // The PostgreSQL driver sends the JVM timezone when opening a connection.
    TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
    SpringApplication.run(ClinicQueueApplication.class, args);
  }
}
