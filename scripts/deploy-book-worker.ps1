# Builds and deploys the private worker that draws 문집 PDFs. Run scripts/setup-book-infra.ps1 once first.
param([Parameter(Mandatory=$true)][string]$Account,[Parameter(Mandatory=$true)][string]$Tag,[string]$Project='book-9b8ce',[string]$Region='asia-northeast3',[string]$Bucket='book-9b8ce.firebasestorage.app')
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$image="$Region-docker.pkg.dev/$Project/homework-workers/book:$Tag"
# The page templates are shared with the web app's preview; the container needs its own copy.
Remove-Item -Recurse -Force workers/book/print -ErrorAction SilentlyContinue
Copy-Item -Recurse src/modules/class-book/print workers/book/print
try {
  & gcloud.cmd builds submit workers/book --config workers/book/cloudbuild.yaml --substitutions "_IMAGE=$image" --service-account "projects/$Project/serviceAccounts/homework-video-build@$Project.iam.gserviceaccount.com" --gcs-source-staging-dir "gs://$Project-video-build-source/source" --region $Region --project $Project --account $Account --quiet
  if($LASTEXITCODE -ne 0){throw 'Book worker container build failed'}
} finally { Remove-Item -Recurse -Force workers/book/print -ErrorAction SilentlyContinue }
# Temporary files count as memory on Cloud Run: a 2,000-work book needs the parts and the joined file at once.
& gcloud.cmd run deploy homework-book-worker --image $image --service-account "homework-book-worker@$Project.iam.gserviceaccount.com" --region $Region --project $Project --account $Account --cpu 4 --memory 8Gi --concurrency 1 --timeout 1800 --min-instances 0 --max-instances 2 --no-allow-unauthenticated --update-env-vars "BOOK_STORAGE_BUCKET=$Bucket,GOOGLE_CLOUD_PROJECT=$Project" --quiet
if($LASTEXITCODE -ne 0){throw 'Book worker deployment failed'}
& gcloud.cmd run services add-iam-policy-binding homework-book-worker --region $Region --project $Project --account $Account --member "serviceAccount:homework-book-tasks@$Project.iam.gserviceaccount.com" --role roles/run.invoker --quiet
if($LASTEXITCODE -ne 0){throw 'Book task invocation permission failed'}
& gcloud.cmd run services describe homework-book-worker --region $Region --project $Project --account $Account --format 'value(status.url)'
