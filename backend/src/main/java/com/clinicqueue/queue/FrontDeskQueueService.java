package com.clinicqueue.queue;

import static com.clinicqueue.queue.QueueFailure.Reason.DOCTOR_NOT_FOUND;

import com.clinicqueue.queue.QueueResponses.DailyVisits;
import com.clinicqueue.queue.QueueResponses.DoctorSummary;
import com.clinicqueue.queue.QueueResponses.Registration;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class FrontDeskQueueService {
  private final QueueRepository queues;
  private final ClinicTime time;

  FrontDeskQueueService(QueueRepository queues, ClinicTime time) {
    this.queues = queues;
    this.time = time;
  }

  List<DoctorSummary> doctors() {
    return queues.doctors();
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Registration register(RegistrationRequest request) {
    var registeredAt = time.now();
    var date = time.dateAt(registeredAt);
    var doctor = queues.activeDoctorForRegistration(request.doctorId())
        .orElseThrow(() -> new QueueFailure(DOCTOR_NOT_FOUND));
    int number = queues.allocateNumber(doctor.doctorId(), date);
    long visitId = queues.insertVisit(doctor.doctorId(), date, number, registeredAt);
    queues.insertDetails(visitId, request);
    return new Registration(visitId, doctor, number, date, VisitState.WAITING, registeredAt);
  }

  DailyVisits today() {
    var date = time.dateAt(time.now());
    return new DailyVisits(date, queues.visitsRegisteredOn(date));
  }
}
