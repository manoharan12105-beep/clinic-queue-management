package com.clinicqueue.config;

import com.clinicqueue.exception.ApiError;
import com.clinicqueue.identity.StaffJwtAuthentication;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import tools.jackson.databind.ObjectMapper;

@Configuration
class SecurityConfig {
  @Bean
  SecurityFilterChain apiSecurity(
      HttpSecurity http,
      ObjectMapper json,
      StaffJwtAuthentication staffAuthentication,
      @Value("${clinic.cors.allowed-origins:}") List<String> origins) throws Exception {
    if (origins.stream().anyMatch(origin -> origin.contains("*"))) {
      throw new IllegalArgumentException("Use explicit CORS origins.");
    }

    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/health", cors(origins, "GET", List.of()));
    source.registerCorsConfiguration("/api/public/queue", cors(origins, "GET", List.of("Authorization")));
    source.registerCorsConfiguration("/api/auth/login", cors(origins, "POST", List.of("Content-Type")));
    source.registerCorsConfiguration("/api/admin/doctors",
        cors(origins, List.of("GET", "POST"), List.of("Authorization", "Content-Type")));
    source.registerCorsConfiguration("/api/admin/doctors/{id}",
        cors(origins, List.of("GET", "PATCH"), List.of("Authorization", "Content-Type")));
    source.registerCorsConfiguration("/api/admin/doctors/{id}/status",
        cors(origins, "PATCH", List.of("Authorization", "Content-Type")));
    source.registerCorsConfiguration("/api/admin/doctors/{id}/visit-history", cors(origins, "GET", List.of("Authorization")));
    source.registerCorsConfiguration("/api/front-desk/doctors", cors(origins, "GET", List.of("Authorization")));
    source.registerCorsConfiguration("/api/front-desk/visits",
        cors(origins, "POST", List.of("Authorization", "Content-Type")));
    source.registerCorsConfiguration("/api/front-desk/visits/today", cors(origins, "GET", List.of("Authorization")));
    source.registerCorsConfiguration("/api/doctor/queue", cors(origins, "GET", List.of("Authorization")));
    source.registerCorsConfiguration("/api/doctor/queue/call-next", cors(origins, "POST", List.of("Authorization")));
    source.registerCorsConfiguration("/api/doctor/queue/current/{visitId}/done",
        cors(origins, "POST", List.of("Authorization")));

    var paths = PathPatternRequestMatcher.withDefaults();
    var health = paths.matcher(HttpMethod.GET, "/api/health");
    var publicQueue = paths.matcher(HttpMethod.GET, "/api/public/queue");
    var login = paths.matcher(HttpMethod.POST, "/api/auth/login");
    var bearerTokens = new DefaultBearerTokenResolver();
    AuthenticationEntryPoint unauthorized = (request, response, failure) -> {
      if (failure instanceof OAuth2AuthenticationException oauth
          && "temporarily_unavailable".equals(oauth.getError().getErrorCode())) {
        writeError(json, response, 503, ApiError.DATABASE_UNAVAILABLE);
        return;
      }
      response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
      writeError(json, response, 401, new ApiError("UNAUTHORIZED", "Staff authentication is required."));
    };

    return http
        .cors(config -> config.configurationSource(source))
        .csrf(AbstractHttpConfigurer::disable)
        .sessionManagement(config -> config.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .requestCache(AbstractHttpConfigurer::disable)
        .logout(AbstractHttpConfigurer::disable)
        .oauth2ResourceServer(config -> config
            .bearerTokenResolver(request -> health.matches(request) || login.matches(request) || publicQueue.matches(request)
                ? null : bearerTokens.resolve(request))
            .authenticationEntryPoint(unauthorized)
            .jwt(jwt -> jwt.jwtAuthenticationConverter(staffAuthentication)))
        .exceptionHandling(config -> config
            .authenticationEntryPoint(unauthorized)
            .accessDeniedHandler((request, response, failure) ->
                writeError(json, response, 403, new ApiError("FORBIDDEN", "Access is denied."))))
        .authorizeHttpRequests(config -> config
            .requestMatchers(health, login, publicQueue).permitAll()
            .requestMatchers(HttpMethod.GET, "/api/admin/doctors", "/api/admin/doctors/{id}",
                "/api/admin/doctors/{id}/visit-history").hasRole("ADMIN")
            .requestMatchers(HttpMethod.POST, "/api/admin/doctors").hasRole("ADMIN")
            .requestMatchers(HttpMethod.PATCH, "/api/admin/doctors/{id}", "/api/admin/doctors/{id}/status").hasRole("ADMIN")
            .requestMatchers(HttpMethod.GET, "/api/front-desk/doctors", "/api/front-desk/visits/today")
                .hasRole("FRONT_DESK")
            .requestMatchers(HttpMethod.POST, "/api/front-desk/visits").hasRole("FRONT_DESK")
            .requestMatchers(HttpMethod.GET, "/api/doctor/queue").hasRole("DOCTOR")
            .requestMatchers(HttpMethod.POST, "/api/doctor/queue/call-next",
                "/api/doctor/queue/current/{visitId}/done").hasRole("DOCTOR")
            .anyRequest().denyAll())
        .build();
  }

  private CorsConfiguration cors(List<String> origins, String method, List<String> headers) {
    return cors(origins, List.of(method), headers);
  }

  private CorsConfiguration cors(List<String> origins, List<String> methods, List<String> headers) {
    CorsConfiguration configuration = new CorsConfiguration();
    configuration.setAllowedOrigins(origins);
    configuration.setAllowedMethods(methods);
    configuration.setAllowedHeaders(headers);
    return configuration;
  }

  private void writeError(ObjectMapper json, HttpServletResponse response, int status, ApiError error)
      throws IOException {
    response.setStatus(status);
    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    json.writeValue(response.getOutputStream(), error);
  }
}
