package com.clinicqueue.queue;

import com.clinicqueue.queue.QueueResponses.DailyVisits;
import com.clinicqueue.queue.QueueResponses.DoctorSummary;
import com.clinicqueue.queue.QueueResponses.Registration;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/front-desk")
class FrontDeskQueueController {
  private final FrontDeskQueueService queue;

  FrontDeskQueueController(FrontDeskQueueService queue) {
    this.queue = queue;
  }

  @GetMapping("/doctors")
  List<DoctorSummary> doctors() {
    return queue.doctors();
  }

  @PostMapping("/visits")
  ResponseEntity<Registration> register(@Valid @RequestBody RegistrationRequest request) {
    return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore())
        .body(queue.register(request));
  }

  @GetMapping("/visits/today")
  ResponseEntity<DailyVisits> today() {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(queue.today());
  }
}
