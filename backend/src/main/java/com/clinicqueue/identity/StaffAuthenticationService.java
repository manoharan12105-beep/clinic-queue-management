package com.clinicqueue.identity;

import java.util.UUID;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
class StaffAuthenticationService {
  private final StaffAccountRepository accounts;
  private final StaffJwtTokens tokens;
  private final DoctorAccountAccess doctors;
  private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
  private final String dummyHash = passwords.encode(UUID.randomUUID().toString());

  StaffAuthenticationService(StaffAccountRepository accounts, StaffJwtTokens tokens, DoctorAccountAccess doctors) {
    this.accounts = accounts;
    this.tokens = tokens;
    this.doctors = doctors;
  }

  LoginResponse login(LoginRequest request) {
    var account = accounts.findByLogin(request.login());
    boolean matches = passwords.matches(
        request.password(), account.map(StaffAccount::passwordHash).orElse(dummyHash));
    if (!matches || account.isEmpty()) {
      throw new BadCredentialsException("Invalid login or password.");
    }
    return tokens.issue(doctors.activePrincipal(account.orElseThrow().principal())
        .orElseThrow(() -> new BadCredentialsException("Invalid login or password.")));
  }
}
