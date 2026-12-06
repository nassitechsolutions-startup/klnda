# Image of the nightly backup job (README.md next to this file). PostgreSQL 18 like Neon: its
# pg_dump reads the production server, and its server runs the restore test inside the job.
FROM postgres:18-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends age rclone curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY backup.sh /usr/local/bin/klnda-backup
RUN chmod 0755 /usr/local/bin/klnda-backup
# initdb refuses to run as root; the job needs no more than the postgres user.
USER postgres
WORKDIR /tmp
ENTRYPOINT ["/usr/local/bin/klnda-backup"]
