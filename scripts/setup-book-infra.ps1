# One-time setup for the 문집 worker: two service accounts, a private bucket and a queue. Reuses the build account, image repository and staging bucket of the video worker.
param([Parameter(Mandatory=$true)][string]$Account,[string]$Project='book-9b8ce',[string]$Region='asia-northeast3',[string]$BookBucket='book-9b8ce-class-books')
$ErrorActionPreference='Stop'
function Cloud {param([string[]]$Arguments) & gcloud.cmd @Arguments --project $Project --account $Account --quiet; if($LASTEXITCODE -ne 0){throw "gcloud failed: $($Arguments[0..1] -join ' ')"} }
function Exists {param([string[]]$Arguments) $previous=$ErrorActionPreference;try{$ErrorActionPreference='Continue';& gcloud.cmd @Arguments --project $Project --account $Account --quiet 2>$null | Out-Null;return $LASTEXITCODE -eq 0}finally{$ErrorActionPreference=$previous} }
$worker="homework-book-worker@$Project.iam.gserviceaccount.com"
$tasks="homework-book-tasks@$Project.iam.gserviceaccount.com"
$web="firebase-adminsdk-fbsvc@$Project.iam.gserviceaccount.com"
foreach($name in @('homework-book-worker','homework-book-tasks')){if(!(Exists @('iam','service-accounts','describe',"$name@$Project.iam.gserviceaccount.com"))){Cloud @('iam','service-accounts','create',$name,'--display-name',($name -replace '-',' '))}}
Cloud @('projects','add-iam-policy-binding',$Project,'--member',"serviceAccount:$worker",'--role','roles/datastore.user','--condition=None')
# Finished books have a private bucket of their own, so this worker never gets access to the bucket with student files. Pictures are read with links the web server signs.
if(!(Exists @('storage','buckets','describe',"gs://$BookBucket"))){Cloud @('storage','buckets','create',"gs://$BookBucket",'--location',$Region,'--uniform-bucket-level-access','--public-access-prevention')}
Cloud @('storage','buckets','add-iam-policy-binding',"gs://$BookBucket",'--member',"serviceAccount:$worker",'--role','roles/storage.objectUser')
if(!(Exists @('tasks','queues','describe','homework-book','--location',$Region))){Cloud @('tasks','queues','create','homework-book','--location',$Region,'--max-concurrent-dispatches','2','--max-dispatches-per-second','1','--max-attempts','12','--min-backoff','15s','--max-backoff','300s','--max-retry-duration','14400s')}
Cloud @('tasks','queues','add-iam-policy-binding','homework-book','--location',$Region,'--member',"serviceAccount:$web",'--role','roles/cloudtasks.enqueuer')
Cloud @('iam','service-accounts','add-iam-policy-binding',$tasks,'--member',"serviceAccount:$web",'--role','roles/iam.serviceAccountUser')
Write-Output 'Book infrastructure prepared. Next: scripts/deploy-book-worker.ps1, then runtimeConfig/bookProcessing {enabled, projectId, location, queue: homework-book, bucket, workerUrl, invokerServiceAccount: homework-book-tasks@...}.'
