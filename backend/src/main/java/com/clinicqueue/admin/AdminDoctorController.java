package com.clinicqueue.admin;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/doctors")
class AdminDoctorController {
  private final AdminDoctorService doctors;

  AdminDoctorController(AdminDoctorService doctors) {
    this.doctors = doctors;
  }

  @GetMapping
  ResponseEntity<List<AdminDoctorService.Doctor>> list() {
    return response(doctors.list());
  }

  @GetMapping("/{id}")
  ResponseEntity<AdminDoctorService.Doctor> detail(@PathVariable long id) {
    return response(doctors.detail(id));
  }

  @PostMapping
  ResponseEntity<AdminDoctorService.Doctor> create(@Valid @RequestBody CreateDoctor request) {
    var created = doctors.create(request.displayLabel().strip(), request.login(), request.password());
    return ResponseEntity.created(URI.create("/api/admin/doctors/" + created.doctorId()))
        .cacheControl(CacheControl.noStore()).body(created);
  }

  @PatchMapping("/{id}")
  ResponseEntity<AdminDoctorService.Doctor> rename(@PathVariable long id, @Valid @RequestBody UpdateLabel request) {
    return response(doctors.rename(id, request.displayLabel().strip()));
  }

  @PatchMapping("/{id}/status")
  ResponseEntity<AdminDoctorService.Doctor> status(@PathVariable long id, @Valid @RequestBody UpdateStatus request) {
    return response(doctors.changeStatus(id, request.active()));
  }

  @GetMapping("/{id}/visit-history")
  ResponseEntity<AdminDoctorService.History> history(@PathVariable long id,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
    return response(doctors.history(id, from, to, page, size));
  }

  private <T> ResponseEntity<T> response(T body) {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
  }

  record CreateDoctor(@NotBlank @Size(max = 120) String displayLabel, @NotBlank @Size(max = 128) String login,
                      String password) {
    @AssertTrue
    public boolean isValidCredentials() {
      return login != null && login.equals(login.strip()) && login.codePoints().noneMatch(Character::isISOControl)
          && password != null && !password.isBlank() && password.length() >= 12 && password.length() <= 72
          && StandardCharsets.UTF_8.newEncoder().canEncode(password)
          && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    @Override
    public String toString() { return "CreateDoctor[redacted]"; }
  }

  record UpdateLabel(@NotBlank @Size(max = 120) String displayLabel) {}
  record UpdateStatus(@NotNull Boolean active) {}
}
