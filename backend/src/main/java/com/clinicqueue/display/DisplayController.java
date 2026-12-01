package com.clinicqueue.display;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class DisplayController {
  private final DisplayService display;

  DisplayController(DisplayService display) {
    this.display = display;
  }

  @GetMapping("/api/public/queue")
  ResponseEntity<DisplayResponse> queue() {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(display.queue());
  }
}
