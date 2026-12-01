package com.clinicqueue.queue;

import com.clinicqueue.identity.StaffPrincipal;
import com.clinicqueue.queue.QueueResponses.Completion;
import com.clinicqueue.queue.QueueResponses.DoctorQueue;
import com.clinicqueue.queue.QueueResponses.DoctorVisit;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/doctor/queue")
class DoctorQueueController {
  private final DoctorQueueService queue;

  DoctorQueueController(DoctorQueueService queue) {
    this.queue = queue;
  }

  @GetMapping
  ResponseEntity<DoctorQueue> queue(@AuthenticationPrincipal StaffPrincipal principal) {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(queue.queue(principal));
  }

  @PostMapping("/call-next")
  ResponseEntity<DoctorVisit> callNext(@AuthenticationPrincipal StaffPrincipal principal) {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(queue.callNext(principal));
  }

  @PostMapping("/current/{visitId}/done")
  ResponseEntity<Completion> done(@AuthenticationPrincipal StaffPrincipal principal, @PathVariable long visitId) {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(queue.done(principal, visitId));
  }
}
