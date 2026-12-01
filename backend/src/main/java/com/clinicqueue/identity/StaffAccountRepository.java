package com.clinicqueue.identity;

import java.util.Optional;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

interface StaffAccountRepository extends Repository<StaffAccount, Long> {
  Optional<StaffAccount> findByLogin(String login);

  @Query("""
      select new com.clinicqueue.identity.StaffPrincipal(a.id, a.role, a.doctorId)
      from StaffAccount a
      where a.id = :id
      """)
  Optional<StaffPrincipal> findCurrentPrincipal(@Param("id") long id);
}
