package com.clinicqueue.display;

import java.util.List;

record DisplayResponse(List<Doctor> doctors) {
  record Doctor(long doctorId, String doctorLabel, Integer currentNumber, List<Integer> upcomingNumbers) {}
}
