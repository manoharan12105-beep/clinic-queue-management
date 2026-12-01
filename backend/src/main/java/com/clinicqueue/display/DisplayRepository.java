package com.clinicqueue.display;

import com.zaxxer.hikari.HikariDataSource;
import java.sql.Array;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class DisplayRepository {
  private final HikariDataSource pool;
  private final JdbcTemplate jdbc;

  DisplayRepository(@Qualifier("displayDataSource") HikariDataSource pool) {
    this.pool = pool;
    this.jdbc = new JdbcTemplate(pool);
    this.jdbc.setQueryTimeout(2);
  }

  List<DisplayResponse.Doctor> read() {
    if (pool.getJdbcUrl() == null) {
      throw DisplayFailure.unavailable();
    }
    try {
      return jdbc.query("""
          SELECT doctor_id, doctor_label, current_number, upcoming_numbers
          FROM display.queue_board
          ORDER BY doctor_id
          """, (row, index) -> new DisplayResponse.Doctor(
          row.getLong("doctor_id"), row.getString("doctor_label"),
          row.getObject("current_number", Integer.class), numbers(row.getArray("upcoming_numbers"))));
    } catch (DataAccessException unavailable) {
      throw DisplayFailure.unavailable();
    }
  }

  private List<Integer> numbers(Array numbers) throws SQLException {
    if (numbers == null) {
      return null;
    }
    try {
      return List.copyOf(Arrays.asList((Integer[]) numbers.getArray()));
    } finally {
      numbers.free();
    }
  }
}
