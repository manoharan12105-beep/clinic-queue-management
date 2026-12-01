package com.clinicqueue.queue;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.stereotype.Component;

@Component
class ClinicTime {
  private final ZoneId zone;
  private final Clock clock;

  ClinicTime(@Value("${clinic.timezone}") String zone, Clock clock) {
    this.zone = ZoneId.of(zone);
    this.clock = clock;
  }

  @Bean
  static Clock clinicClock() {
    return Clock.systemUTC();
  }

  Instant now() {
    // Match PostgreSQL's microsecond precision without rounding into the next clinic date.
    return clock.instant().truncatedTo(ChronoUnit.MICROS);
  }

  LocalDate dateAt(Instant instant) {
    return instant.atZone(zone).toLocalDate();
  }
}
