# LotHQ database backups

LotHQ's data lives in Supabase. It is protected two ways:

| Backup | Where | How often | Kept |
|---|---|---|---|
| Supabase daily backups (Pro plan) | Inside Supabase | Daily | 7 days |
| Nightly off-site copy (this guide) | Private Amazon S3 bucket | Every night, about 2:17 a.m. Mountain | Nightly copies 90 days; the 1st of each month forever |

The off-site copy is made by the GitHub job in `.github/workflows/nightly-backup.yml`. Each night it saves:

- `lothq-public.dump`: every LotHQ table, its data, the database rules (RLS policies) and functions
- `lothq-auth.dump`: sign-in accounts (`auth.users`, `auth.identities`), so people keep their logins after a restore
- `manifest.txt` and `SHA256SUMS`: when it ran, sizes, table counts, and checksums

Before uploading, the job checks the backup can be read and has a normal number of tables. If anything fails, nothing is uploaded and GitHub emails the repository owner.

LotHQ doesn't store uploaded files in Supabase Storage today. If that changes, those files need their own backup; the database copy doesn't include them.

---

## One-time setup

### 1. Create the S3 bucket (AWS console)

1. Sign in to the AWS console and open **S3**.
2. Pick the region at the top right. Use the same region as LotHQ's email (SES) if you're unsure, for example **US West (Oregon) us-west-2**.
3. Click **Create bucket**.
   - **Bucket name:** something unique, for example `lothq-db-backups-2026`.
   - **Block all public access:** leave it **on**.
   - **Bucket Versioning:** **Enable**.
   - **Default encryption:** leave **SSE-S3**.
   - **Object Lock** (under Advanced settings): **Enable**, and tick the acknowledgement.
4. Click **Create bucket**.

### 2. Lock backups so they can't be deleted early

1. Open the bucket, go to **Properties**, find **Object Lock**, click **Edit**.
2. **Default retention:** Enable. **Mode:** Governance. **Retention period:** 90 days.
3. Save.

No one can delete or overwrite a backup for 90 days, even with a stolen key. (Governance mode can still be overridden by the AWS account owner with a special permission, which is safer than Compliance mode while getting started.)

### 3. Age out old copies automatically

Open the bucket, go to **Management**, click **Create lifecycle rule** twice:

**Rule 1: nightly copies**
- Name: `expire-nightly`
- Limit the scope with a prefix: `nightly/`
- Action: **Expire current versions of objects**, after **91** days
- Action: **Permanently delete noncurrent versions of objects**, after **1** day

**Rule 2: monthly copies**
- Name: `archive-monthly`
- Prefix: `monthly/`
- Action: **Move current versions of objects between storage classes**: **Glacier Deep Archive**, **1** day after creation
- (No expiry: monthly copies are kept forever.)

### 4. Create an upload-only key

1. Open **IAM**, then **Users**, then **Create user**. Name: `lothq-backup-uploader`. Don't give it console access.
2. On permissions, choose **Attach policies directly**, then **Create policy**, open the **JSON** tab and paste this (change the bucket name):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "UploadBackupsOnly",
         "Effect": "Allow",
         "Action": "s3:PutObject",
         "Resource": "arn:aws:s3:::lothq-db-backups-2026/*"
       }
     ]
   }
   ```

   Name it `lothq-backup-upload-only` and attach it to the user.
3. Open the user, go to **Security credentials**, then **Create access key**, choose **Application running outside AWS**.
4. Copy the **Access key ID** and **Secret access key** right away. The secret is shown only once.

This key can add backups but can't read, list or delete anything.

### 5. Get the Supabase connection string

1. In Supabase, open the LotHQ project and click **Connect** at the top.
2. Choose **Session pooler** (not "Direct connection", which GitHub can't reach, and not "Transaction pooler").
3. Copy the URI. It looks like
   `postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`
4. Replace `[YOUR-PASSWORD]` with the database password. If you don't know it, reset it under **Database > Settings > Reset database password**. LotHQ's website doesn't use this password, so resetting it doesn't affect the site.

### 6. Add the five GitHub secrets

In GitHub, open the LotHQ repository, then **Settings > Secrets and variables > Actions > New repository secret**:

| Name | Value |
|---|---|
| `SUPABASE_DB_URL` | The connection string from step 5, with the password filled in |
| `BACKUP_AWS_ACCESS_KEY_ID` | Access key ID from step 4 |
| `BACKUP_AWS_SECRET_ACCESS_KEY` | Secret access key from step 4 |
| `BACKUP_S3_BUCKET` | The bucket name, e.g. `lothq-db-backups-2026` |
| `BACKUP_AWS_REGION` | The bucket's region code, e.g. `us-west-2` |

### 7. Run it once

GitHub, then **Actions**, then **Nightly database backup**, then **Run workflow**. It takes a few minutes. When it's green, the S3 bucket should have a `nightly/` folder with today's date.

---

## Checking on it

- **GitHub > Actions > Nightly database backup:** one green run per night. GitHub emails the owner if a run fails.
- **S3 bucket:** `nightly/YYYY/MM/DD/` folders for the last 90 days, and `monthly/YYYY/MM/` folders.

---

## Restoring

Use Supabase's own daily backups first for anything in the last 7 days (**Database > Backups** in Supabase, one click). Use the off-site copy when the problem is older than that, or Supabase itself is unavailable.

The safe way is to restore into a **new** Supabase project, check it, then point LotHQ at it. Never restore over the live database without a copy.

You need the PostgreSQL 17 tools (`pg_restore`) on a computer, and an AWS login that can read the bucket (the upload-only key can't).

1. Download a backup folder from S3, for example `nightly/2027/03/14/20270314T091702Z/`. Copies in `monthly/` are in Glacier Deep Archive: first choose **Initiate restore** on them in S3 (takes up to 12 hours), then download.
2. Check the files: `sha256sum -c SHA256SUMS`
3. Create a new Supabase project and copy its **Session pooler** connection string, as in setup step 5. Call it `NEW_DB` below.
4. Restore LotHQ's tables, rules and data:

   ```
   pg_restore --dbname "$NEW_DB" --no-owner --no-privileges lothq-public.dump
   ```

   A message that `schema "public" already exists` is expected and harmless.
5. Restore sign-in accounts:

   ```
   pg_restore --dbname "$NEW_DB" --data-only lothq-auth.dump
   ```

6. Spot-check in the new project's Table Editor: properties, units, permits and users are there and the counts look right.
7. Point LotHQ at the new project: in Netlify, update `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`; in the HTML pages, update `SUPABASE_URL` and `SUPABASE_ANON`. Then redeploy.

**Restore test:** do steps 1 to 6 once after setup, then about every six months, and note the date. SOC 2 auditors ask for this.
