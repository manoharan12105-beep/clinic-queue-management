package com.clinicqueue.identity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "staff_account", schema = "clinic_private")
class StaffAccount {
  @Id
  private Long id;

  private String login;

  @Column(name = "password_hash")
  private String passwordHash;

  @Enumerated(EnumType.STRING)
  private StaffRole role;

  @Column(name = "doctor_id")
  private Long doctorId;

  protected StaffAccount() {}

  String passwordHash() {
    return passwordHash;
  }

  StaffPrincipal principal() {
    return new StaffPrincipal(id, role, doctorId);
  }
}
