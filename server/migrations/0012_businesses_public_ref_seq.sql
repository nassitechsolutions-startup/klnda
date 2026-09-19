-- klnda-spec.md §9.0/§17 #29: readable sequential references ('KL-xxxx') from a dedicated
-- sequence, never a truncated UUID — mirrors 0011's appointments_public_ref_seq, needed now that
-- the onboarding submit endpoint actually creates businesses rows.
CREATE SEQUENCE businesses_public_ref_seq START 1000;
