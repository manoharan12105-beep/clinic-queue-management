package com.clinicqueue.config;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
class SecurityConfig {
  @Bean
  SecurityFilterChain apiSecurity(
      HttpSecurity http,
      @Value("${clinic.cors.allowed-origins:}") List<String> origins) throws Exception {
    if (origins.stream().anyMatch(origin -> origin.contains("*"))) {
      throw new IllegalArgumentException("Use explicit CORS origins.");
    }

    CorsConfiguration cors = new CorsConfiguration();
    cors.setAllowedOrigins(origins);
    cors.setAllowedMethods(List.of("GET"));
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/health", cors);

    return http
        .cors(config -> config.configurationSource(source))
        .sessionManagement(config -> config.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .requestCache(AbstractHttpConfigurer::disable)
        .logout(AbstractHttpConfigurer::disable)
        .exceptionHandling(config -> config
            .authenticationEntryPoint((request, response, failure) -> response.setStatus(403))
            .accessDeniedHandler((request, response, failure) -> response.setStatus(403)))
        .authorizeHttpRequests(config -> config
            .requestMatchers(HttpMethod.GET, "/api/health").permitAll()
            .anyRequest().denyAll())
        .build();
  }
}
