# One-time setup for the 문집 worker: two service accounts and a queue. Reuses the build account, image repository and staging bucket of the video worker.
param([Parameter(Mandatory=$true)][string]$Account,[string]$Project='book-9b8ce',[string]$Region='asia-northeast3',[string]$Bucket='book-9b8ce.firebasestorage.app')
$ErrorActionPreference='Stop'
function Cloud {param([string[]]$Arguments) & gcloud.cmd @Arguments --project $Project --account $Account --quiet; if($LASTEXITCODE -ne 0){throw "gcloud failed: $($Arguments[0..1] -join ' ')"} }
function Exists {param([string[]]$Arguments) $previous=$ErrorActionPreference;try{$ErrorActionPreference='Continue';& gcloud.cmd @Arguments --project $Project --account $Account --quiet 2>$null | Out-Null;return $LASTEXITCODE -eq 0}finally{$ErrorActionPreference=$previous} }
New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot '../.qa') | Out-Null
$worker="homework-book-worker@$Project.iam.gserviceaccount.com"
$tasks="homework-book-tasks@$Project.iam.gserviceaccount.com"
$web="firebase-adminsdk-fbsvc@$Project.iam.gserviceaccount.com"
foreach($name in @('homework-book-worker','homework-book-tasks')){if(!(Exists @('iam','service-accounts','describe',"$name@$Project.iam.gserviceaccount.com"))){Cloud @('iam','service-accounts','create',$name,'--display-name',($name -replace '-',' '))}}
Cloud @('projects','add-iam-policy-binding',$Project,'--member',"serviceAccount:$worker",'--role','roles/datastore.user','--condition=None')
# Storage: only the book folder. Pictures are read with links the web server signs.
$conditionPath=Join-Path $PSScriptRoot '../.qa/book-storage-condition.json'
@{title='class-book-objects';description='Read and write class book files only';expression="resource.name.startsWith('projects/_/buckets/$Bucket/objects/class-artbooks/books/')"}|ConvertTo-Json|Set-Content -LiteralPath $conditionPath -Encoding utf8
Cloud @('storage','buckets','add-iam-policy-binding',"gs://$Bucket",'--member',"serviceAccount:$worker",'--role','roles/storage.objectUser','--condition-from-file',$conditionPath)
if(!(Exists @('tasks','queues','describe','homework-book','--location',$Region))){Cloud @('tasks','queues','create','homework-book','--location',$Region,'--max-concurrent-dispatches','2','--max-dispatches-per-second','1','--max-attempts','12','--min-backoff','15s','--max-backoff','300s','--max-retry-duration','14400s')}
Cloud @('tasks','queues','add-iam-policy-binding','homework-book','--location',$Region,'--member',"serviceAccount:$web",'--role','roles/cloudtasks.enqueuer')
Cloud @('iam','service-accounts','add-iam-policy-binding',$tasks,'--member',"serviceAccount:$web",'--role','roles/iam.serviceAccountUser')
Write-Output 'Book infrastructure prepared. Next: scripts/deploy-book-worker.ps1, then runtimeConfig/bookProcessing {enabled, projectId, location, queue: homework-book, workerUrl, invokerServiceAccount: homework-book-tasks@...}.'
