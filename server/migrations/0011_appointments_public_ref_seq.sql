-- klnda-spec.md §17 #29: readable sequential references ('KLN-xxxx') from a dedicated sequence,
-- never a truncated UUID.
CREATE SEQUENCE appointments_public_ref_seq START 1000;
