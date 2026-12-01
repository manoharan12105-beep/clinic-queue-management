package com.clinicqueue.common.health;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class HealthController {
  private final JdbcTemplate database;

  HealthController(JdbcTemplate database) {
    this.database = database;
  }

  @GetMapping("/api/health")
  ResponseEntity<HealthResponse> health() {
    database.queryForObject("SELECT 1", Integer.class);
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(new HealthResponse("UP"));
  }

  record HealthResponse(String status) {}
}
