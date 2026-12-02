package com.clinicqueue.identity;

import java.util.List;
import org.springframework.core.convert.converter.Converter;
import org.springframework.dao.DataAccessException;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

@Component
public class StaffJwtAuthentication implements Converter<Jwt, AbstractAuthenticationToken> {
  private final StaffAccountRepository accounts;
  private final DoctorAccountAccess doctors;

  StaffJwtAuthentication(StaffAccountRepository accounts, DoctorAccountAccess doctors) {
    this.accounts = accounts;
    this.doctors = doctors;
  }

  @Override
  public AbstractAuthenticationToken convert(Jwt jwt) {
    StaffPrincipal claimed = claimedPrincipal(jwt);
    StaffPrincipal current;
    try {
      current = accounts.findCurrentPrincipal(claimed.accountId())
          .flatMap(doctors::activePrincipal)
          .filter(claimed::equals)
          .orElseThrow(this::invalidToken);
    } catch (DataAccessException unavailable) {
      throw new OAuth2AuthenticationException("temporarily_unavailable");
    }
    return UsernamePasswordAuthenticationToken.authenticated(current, null,
        List.of(new SimpleGrantedAuthority("ROLE_" + current.role().name())));
  }

  private StaffPrincipal claimedPrincipal(Jwt jwt) {
    if (!(jwt.getClaims().get("sub") instanceof String subject) || !subject.matches("[1-9][0-9]{0,18}")
        || !(jwt.getClaims().get("role") instanceof String roleName)) {
      throw invalidToken();
    }
    try {
      long accountId = Long.parseLong(subject);
      StaffRole role = StaffRole.valueOf(roleName);
      Object claim = jwt.getClaims().get("doctor_id");
      boolean hasVersion = jwt.getClaims().containsKey("doctor_token_version");
      Object version = jwt.getClaims().get("doctor_token_version");
      if (role != StaffRole.DOCTOR && !jwt.getClaims().containsKey("doctor_id") && !hasVersion) {
        return new StaffPrincipal(accountId, role, null);
      }
      if (role == StaffRole.DOCTOR && (claim instanceof Integer || claim instanceof Long)
          && (!hasVersion || version instanceof Integer || version instanceof Long)) {
        return new StaffPrincipal(accountId, role, ((Number) claim).longValue(),
            hasVersion ? ((Number) version).longValue() : 0);
      }
    } catch (IllegalArgumentException invalid) {
      throw invalidToken();
    }
    throw invalidToken();
  }

  private OAuth2AuthenticationException invalidToken() {
    return new OAuth2AuthenticationException("invalid_token");
  }
}
