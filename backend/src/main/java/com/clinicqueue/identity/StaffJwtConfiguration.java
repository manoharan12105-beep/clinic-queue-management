package com.clinicqueue.identity;

import com.nimbusds.jwt.SignedJWT;
import java.text.ParseException;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

@Configuration
class StaffJwtConfiguration {
  @Bean
  SecretKey staffJwtKey(@Value("${clinic.auth.jwt-secret-base64}") String encoded) {
    byte[] key;
    try {
      key = Base64.getDecoder().decode(encoded);
    } catch (IllegalArgumentException invalid) {
      throw invalidKey();
    }
    if (key.length < 32) {
      throw invalidKey();
    }
    return new SecretKeySpec(key, "HmacSHA256");
  }

  @Bean
  JwtEncoder staffJwtEncoder(SecretKey staffJwtKey) {
    return NimbusJwtEncoder.withSecretKey(staffJwtKey).algorithm(MacAlgorithm.HS256).build();
  }

  @Bean
  JwtDecoder staffJwtDecoder(SecretKey staffJwtKey) {
    NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(staffJwtKey)
        .macAlgorithm(MacAlgorithm.HS256)
        .build();
    decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
        new JwtTimestampValidator(Duration.ZERO), this::validateClaims));
    return decoder;
  }

  private OAuth2TokenValidatorResult validateClaims(Jwt jwt) {
    Instant issuedAt = jwt.getIssuedAt();
    Instant expiresAt = jwt.getExpiresAt();
    Instant now = Instant.now();
    if (hasStringSubject(jwt)
        && StaffJwtTokens.ISSUER.equals(jwt.getClaimAsString("iss"))
        && List.of(StaffJwtTokens.AUDIENCE).equals(jwt.getAudience())
        && issuedAt != null && !issuedAt.isAfter(now)
        && expiresAt != null && expiresAt.isAfter(now) && expiresAt.isAfter(issuedAt)
        && Duration.between(issuedAt, expiresAt).compareTo(StaffJwtTokens.LIFETIME) <= 0) {
      return OAuth2TokenValidatorResult.success();
    }
    return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token"));
  }

  private boolean hasStringSubject(Jwt jwt) {
    // Nimbus normalizes the subject during decoding. Check its type in the verified payload.
    try {
      return SignedJWT.parse(jwt.getTokenValue()).getPayload().toJSONObject().get("sub") instanceof String;
    } catch (ParseException invalid) {
      return false;
    }
  }

  private IllegalArgumentException invalidKey() {
    return new IllegalArgumentException("CLINIC_JWT_SECRET_BASE64 must contain at least 32 Base64-encoded bytes.");
  }
}
