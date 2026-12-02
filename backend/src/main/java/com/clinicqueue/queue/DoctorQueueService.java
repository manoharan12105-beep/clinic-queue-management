package com.clinicqueue.queue;

import static com.clinicqueue.queue.QueueFailure.Reason.DOCTOR_NOT_FOUND;
import static com.clinicqueue.queue.QueueFailure.Reason.INVALID_REQUEST;
import static com.clinicqueue.queue.QueueFailure.Reason.INVALID_VISIT_STATE;
import static com.clinicqueue.queue.QueueFailure.Reason.PATIENT_ALREADY_CALLED;
import static com.clinicqueue.queue.QueueFailure.Reason.QUEUE_EMPTY;
import static com.clinicqueue.queue.QueueFailure.Reason.QUEUE_POLICY_PENDING;
import static com.clinicqueue.queue.QueueFailure.Reason.VISIT_NOT_FOUND;

import com.clinicqueue.identity.StaffPrincipal;
import com.clinicqueue.queue.QueueResponses.Completion;
import com.clinicqueue.queue.QueueResponses.DoctorQueue;
import com.clinicqueue.queue.QueueResponses.DoctorVisit;
import java.time.Instant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class DoctorQueueService {
  private final QueueRepository queues;
  private final ClinicTime time;

  DoctorQueueService(QueueRepository queues, ClinicTime time) {
    this.queues = queues;
    this.time = time;
  }

  DoctorQueue queue(StaffPrincipal principal) {
    return queues.doctorQueue(principal.doctorId(), time.dateAt(time.now()));
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public DoctorVisit callNext(StaffPrincipal principal) {
    long doctorId = principal.doctorId();
    var calledAt = lockAndCheckPolicy(principal);
    var date = time.dateAt(calledAt);
    if (queues.hasCalledVisit(doctorId)) {
      throw new QueueFailure(PATIENT_ALREADY_CALLED);
    }
    long visitId = queues.firstWaitingId(doctorId, date).orElseThrow(() -> new QueueFailure(QUEUE_EMPTY));
    if (queues.call(doctorId, visitId, date, calledAt) != 1) {
      throw new QueueFailure(INVALID_VISIT_STATE);
    }
    return queues.doctorVisit(doctorId, visitId).orElseThrow(() -> new QueueFailure(VISIT_NOT_FOUND));
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Completion done(StaffPrincipal principal, long visitId) {
    if (visitId <= 0) {
      throw new QueueFailure(INVALID_REQUEST);
    }
    long doctorId = principal.doctorId();
    var doneAt = lockAndCheckPolicy(principal);
    var date = time.dateAt(doneAt);
    if (!queues.hasVisit(doctorId, visitId)) {
      throw new QueueFailure(VISIT_NOT_FOUND);
    }
    return queues.complete(doctorId, visitId, date, doneAt)
        .orElseThrow(() -> new QueueFailure(INVALID_VISIT_STATE));
  }

  private Instant lockAndCheckPolicy(StaffPrincipal principal) {
    long doctorId = principal.doctorId();
    if (!queues.lockDoctor(doctorId, principal.doctorTokenVersion())) {
      throw new QueueFailure(DOCTOR_NOT_FOUND);
    }
    Instant now = time.now();
    if (queues.hasEarlierUnfinished(doctorId, time.dateAt(now))) {
      throw new QueueFailure(QUEUE_POLICY_PENDING);
    }
    return now;
  }
}
