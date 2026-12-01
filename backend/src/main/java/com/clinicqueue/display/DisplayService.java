package com.clinicqueue.display;

import org.springframework.stereotype.Service;

@Service
class DisplayService {
  private final DisplayRepository display;

  DisplayService(DisplayRepository display) {
    this.display = display;
  }

  DisplayResponse queue() {
    var doctors = display.read();
    if (doctors.stream().anyMatch(doctor -> doctor.upcomingNumbers() == null)) {
      throw DisplayFailure.policyPending();
    }
    return new DisplayResponse(doctors);
  }
}
