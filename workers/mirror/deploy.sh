#!/usr/bin/env bash
# Deploys the Firestore → Supabase mirror (Cloud Run + Eventarc + nightly map rebuild). Idempotent.
# The DB URL lives only in Secret Manager (ourclass-database-url); this script never reads or prints it.
set -euo pipefail
P=book-9b8ce R=asia-northeast3 S=homework-mirror
SA="$S@$P.iam.gserviceaccount.com"
cd "$(dirname "$0")"
gcloud iam service-accounts describe "$SA" --project=$P >/dev/null 2>&1 || gcloud iam service-accounts create $S --project=$P --display-name="ourclass Firestore mirror"
for role in roles/datastore.viewer roles/eventarc.eventReceiver; do
  gcloud projects add-iam-policy-binding $P --member="serviceAccount:$SA" --role=$role --condition=None --quiet >/dev/null
done
gcloud secrets add-iam-policy-binding ourclass-database-url --project=$P --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor --quiet >/dev/null
[ "${SKIP_BUILD:-}" = 1 ] || gcloud run deploy $S --project=$P --region=$R --source=. --service-account="$SA" --no-allow-unauthenticated \
  --set-secrets=OURCLASS_DATABASE_URL=ourclass-database-url:latest --memory=512Mi --cpu=1 --concurrency=20 --max-instances=3 --timeout=900 --quiet
gcloud run services add-iam-policy-binding $S --project=$P --region=$R --member="serviceAccount:$SA" --role=roles/run.invoker --quiet >/dev/null
gcloud eventarc triggers describe $S --project=$P --location=$R >/dev/null 2>&1 || gcloud eventarc triggers create $S --project=$P --location=$R \
  --destination-run-service=$S --destination-run-region=$R --service-account="$SA" \
  --event-filters=type=google.cloud.firestore.document.v1.written --event-filters=database='(default)' \
  --event-filters-path-pattern=document='**' --event-data-content-type=application/protobuf
URL=$(gcloud run services describe $S --project=$P --region=$R --format='value(status.url)')
gcloud scheduler jobs describe $S-rebuild --project=$P --location=$R >/dev/null 2>&1 || gcloud scheduler jobs create http $S-rebuild --project=$P --location=$R \
  --schedule='30 3 * * *' --time-zone=Asia/Seoul --uri="$URL/rebuild" --http-method=POST --attempt-deadline=900s \
  --oidc-service-account-email="$SA" --oidc-token-audience="$URL"
echo "deployed $URL"
