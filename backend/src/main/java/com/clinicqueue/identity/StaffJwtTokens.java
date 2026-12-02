package com.clinicqueue.identity;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Component;

@Component
class StaffJwtTokens {
  static final String ISSUER = "clinic-queue";
  static final String AUDIENCE = "clinic-queue-api";
  static final Duration LIFETIME = Duration.ofMinutes(15);

  private final JwtEncoder encoder;

  StaffJwtTokens(JwtEncoder encoder) {
    this.encoder = encoder;
  }

  LoginResponse issue(StaffPrincipal principal) {
    Instant now = Instant.now();
    JwtClaimsSet.Builder claims = JwtClaimsSet.builder()
        .issuer(ISSUER)
        .audience(List.of(AUDIENCE))
        .subject(Long.toString(principal.accountId()))
        .issuedAt(now)
        .expiresAt(now.plus(LIFETIME))
        .claim("role", principal.role().name());
    if (principal.role() == StaffRole.DOCTOR) {
      claims.claim("doctor_id", principal.doctorId());
      if (principal.doctorTokenVersion() != 0) {
        claims.claim("doctor_token_version", principal.doctorTokenVersion());
      }
    }
    var parameters = JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims.build());
    return new LoginResponse(encoder.encode(parameters).getTokenValue(),
        "Bearer", LIFETIME.toSeconds(), principal.role());
  }
}
