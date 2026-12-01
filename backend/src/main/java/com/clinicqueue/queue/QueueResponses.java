package com.clinicqueue.queue;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

final class QueueResponses {
  private QueueResponses() {}

  record DoctorSummary(long doctorId, String displayLabel) {}

  record Registration(long visitId, DoctorSummary doctor, int queueNumber, LocalDate clinicDate,
                      VisitState state, Instant registeredAt) {}

  record FrontDeskVisit(long visitId, DoctorSummary doctor, int queueNumber, LocalDate clinicDate,
                        VisitState state, Instant registeredAt, String patientName, int age,
                        String mobile, Instant calledAt, Instant doneAt) {
    @Override
    public String toString() {
      return "FrontDeskVisit[redacted]";
    }
  }

  record DailyVisits(LocalDate clinicDate, List<FrontDeskVisit> visits) {}

  record DoctorVisit(long visitId, int queueNumber, LocalDate clinicDate, VisitState state,
                     String patientName, int age, Instant registeredAt, Instant calledAt, Instant doneAt) {
    @Override
    public String toString() {
      return "DoctorVisit[redacted]";
    }
  }

  record DoctorQueue(LocalDate clinicDate, DoctorVisit current, List<DoctorVisit> waiting) {}

  record Completion(long visitId, int queueNumber, VisitState state, Instant registeredAt,
                    Instant calledAt, Instant doneAt) {}
}
