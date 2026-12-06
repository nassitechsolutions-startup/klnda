# Nightly database backup

A Cloud Run job, `klnda-backup` (project `klnda-prod`, `europe-west3`), started every night by Cloud
Scheduler. `backup.sh` dumps the production database, **restores the dump into a throw-away
PostgreSQL inside the job and checks it**, encrypts it with [age](https://age-encryption.org) to the
client's public key, and uploads it to the private R2 bucket `klnda-backups`.

## Why it is built this way

- **Restore-tested every night.** A dump that does not restore, or restores without the same tables
  and migrations, fails the job before anything is uploaded.
- **Encrypted before it leaves the job.** Only the client's age *public* key is configured. The
  private key is kept offline by the client (a password manager, plus a printed copy in a safe), never
  on Google Cloud, Cloudflare or GitHub: a leaked backup is unreadable.
- **Outside the database provider.** Neon's own history covers mistakes of the last hours; this copy
  survives losing the Neon project or account.
- **30 days.** The bucket's lifecycle rule deletes copies older than 30 days. Personal data deleted
  from the database (an account, a KYC document past its year) therefore disappears from the backups
  within 30 days too.

## Configuration

| Setting | Where | Value |
|---|---|---|
| `DATABASE_URL` | Secret Manager `migration-database-url` | the owner connection string (pg_dump must read every table) |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Secret Manager `backup-r2-access-key-id`, `backup-r2-secret-access-key` | an R2 token limited to **Object Read & Write on `klnda-backups` only** |
| `R2_ENDPOINT` | job environment | `https://<account id>.eu.r2.cloudflarestorage.com`: the bucket is in the **EU jurisdiction**, which answers only on the `.eu.` endpoint (the account's other buckets use the plain one) |
| `R2_BACKUP_BUCKET` | job environment | `klnda-backups` |
| `AGE_RECIPIENT` | job environment | the client's age public key, `age1…` |
| `HEARTBEAT_URL` | Secret Manager `heartbeat-backup-url` | Better Stack heartbeat "klnda nightly backup": pinged on success, with `/fail` on failure |

The job runs as `klnda-backup@klnda-prod.iam.gserviceaccount.com`, which can read those three
secrets and nothing else. The Cloud Scheduler job `klnda-backup-nightly` (europe-west3) starts it
every night at **02:00 Africa/Douala**, as `klnda-backup-invoker`, which may only run this job.

First run, 2026-12-04: restore test passed, the copy uploaded, then downloaded and decrypted with
the client's private key (a valid `PGDMP` dump), and refused by any other key.

## Restoring

On a computer that holds the private key file (`klnda-backup-key.txt`), with PostgreSQL 18 and age:

```sh
# 1. Download the copy from the R2 dashboard (bucket klnda-backups, folder daily/), then:
age --decrypt --identity klnda-backup-key.txt --output klnda.dump 2026-12-04T0000Z.dump.age

# 2. Restore into an EMPTY database (a new Neon branch or project), never over production:
pg_restore --no-owner --no-acl --dbname "$TARGET_DATABASE_URL" klnda.dump

# 3. Re-create the API's role on it and point the API at it (server/README.md, "Database roles").
```

Delete the decrypted `klnda.dump` as soon as the restore is done: it holds every account in clear.

## Building and deploying the job

```sh
gcloud builds submit server/deploy/backup --tag europe-west3-docker.pkg.dev/klnda-prod/klnda/backup:<tag>
gcloud run jobs update klnda-backup --image europe-west3-docker.pkg.dev/klnda-prod/klnda/backup:<tag> --region europe-west3
gcloud run jobs execute klnda-backup --region europe-west3 --wait   # a manual run, e.g. before a risky change
```
