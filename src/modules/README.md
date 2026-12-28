# Reusable artwork modules

`voice-caption` and `warm-guestbook` are independent features. Neither imports exhibition components, exhibition records, or exhibition permissions. The host supplies a `ModuleTarget`, with ownership, validated viewer capabilities, container/target identifiers, options and a transaction-time access guard.

## Integration points

- `artwork-extensions/exhibition-adapter.ts`: the exhibition host adapter for voice and guestbook. Digital artbooks use their own `digital-artbook/exhibition-source.ts` adapter.
- `artwork-extensions/slot.tsx`: UI registration. Hosts pass an endpoint, options, display title and an optional function for an artwork's public URL.
- `api/artwork-modules/[...segments]/route.ts`: server feature registration and HTTP boundary. It validates origin and public request limits, then dispatches to the independently loaded feature handler.
- `artwork-extensions/settings.tsx`: reusable switches. Defaults are off. Turning a feature off hides its UI and blocks its API without deleting data.
- `artwork-extensions/review-server.ts` and `review.tsx`: bounded container review, loaded only when the teacher asks to review. New hosts can reuse the review contract.

To add these features to another host, implement a host adapter returning `ModuleTarget`, register its target kind in the HTTP boundary, and render `ArtworkExtensions`. Do not add new host ownership checks inside the voice/guestbook services. Each host must recheck permissions in its `assertFresh` transaction guard. Container keys must include the host namespace.

## Disabling or removing

Set `ARTWORK_MODULES_DISABLED=voice`, `guestbook`, or `voice,guestbook` for a service-wide shutdown. Exhibition settings can disable either feature independently. No migration or deletion is needed. Re-enabling restores existing approved stories and reflections. For source removal, remove the corresponding loader in the UI and HTTP registrations; the other module is independent. Shared types contain options for both but have no runtime dependency on either implementation.

## Voice storage and publication

- Private WAV objects: `module-voice/{ownerUid}/{targetKey}/{recordId}.wav`.
- `moduleVoices/{targetKey}` holds active/draft pointers and at most ten retained recording references. Subcollection `recordings` keeps captions, approval status, immutable audio fingerprint and idempotent lifecycle state.
- `moduleVoiceStorage/{ownerUid}` tracks used and reserved bytes. Default voice budget is100MiB per teacher, independent of the exhibition image budget. The UI allows deletion of older recordings. Deletion blocks playback before physically deleting the file, and quota is released only after deletion succeeds.
- Audio is normalized in the browser to mono16kHz PCM WAV. The server validates the complete canonical WAV header and actual byte length; the60second maximum cannot be bypassed with a client-supplied duration or appended compressed audio.
- STT uses `VOICE_TRANSCRIBE_MODEL`, default `whisper-1` (segment timestamps for synced subtitles; other models fall back to length-based timing), stored as a separate `transcript` beside the caption, and the existing server-only OpenAI key and shared teacher/global request quotas. Requests appear as `voice-caption` in existing AI job telemetry. Audio, transcripts and captions are not written into that job log.
- Saving and editing a caption does not publish it. Only the owning teacher approves it. QR audio requires both exhibition sharing and the public-audio switch. Audio responses verify host access on each request, support byte ranges and are not publicly cached. Old audio URLs stop working when sharing/approval is revoked.
- The uploading student's browser requests the transcript once after upload; teachers can request it for older recordings. Completed transcription requests replay their saved result. Failures require an explicit retry, with a maximum of three provider attempts for a recording; there is no automatic paid retry.

## Guestbook storage and moderation

- `moduleGuestbooks/{targetKey}/entries`: original records, including pending/hidden reflections.
- `published`: approved copies only. Public pagination cannot accidentally include pending rows. A viewer's own two deterministic entry IDs are loaded separately.
- One sticker and one short reflection per signed actor/visitor session per artwork. Repeated requests are idempotent; changing an allowed sticker updates the existing entry. Hidden encouragement cannot be reposted to bypass teacher moderation.
- Fixed stickers can appear immediately. Student/visitor free text always needs teacher approval. Text is limited to one line120characters, with basic contact/link/control-character rejection; teacher moderation remains the publication boundary.
- Visitor cookies are random, HMAC signed, HttpOnly and SameSite=Lax; they are not verified parent identities. The signing secret can be set with `CREATIVE_VISITOR_SECRET`; otherwise it is derived from the service-account private key. Anonymous participation is rate limited by visitor, teacher and IP scope. It does not promise perfect one-person-one-vote identification.
- Public entries omit actor keys and account identifiers. Existing class reflection letters are retained in a separate collapsible area rather than silently migrating or deleting them. The new modules do not grant XP or points based on encouragement.

## QR labels and operations

The QR label links to a stable artwork page (`/gallery/{shareToken}?artwork={artworkId}`), not an expiring object URL. The host checks artwork approval and exhibition sharing before offering the label. The user can print the label or download the QR image. Disabling a module does not disable ordinary artwork viewing; turning exhibition QR sharing off revokes the artwork page too.

All feature data/files are accessed through server APIs, so these modules require no new Firebase client write rules or composite indexes. Do not directly deploy to Vercel: commit/push validated changes and verify GitHub-triggered automatic deployment.

STT implementation reference: [OpenAI file transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text) and [transcription API](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create), checked2026-10-17.

## 디지털 아트북

`digital-artbook/`은 학생별 PDF 포트폴리오 모듈이다. 전시실별 `artbook.enabled`와 `ARTWORK_MODULES_DISABLED=artbook`으로 중지할 수 있다. 자세한 연결·분리 지점, 비공개 보관, 실행 방식과 한도는 루트 `GALLERY_ARTBOOK_IMPLEMENTATION.md`를 따른다.

## 나의 작은 세상

`my-space/`은 기존 보말 지갑을 쓰는 학생 개인 공간 모듈이다. 동물 성장·옷·방·개인 다꾸와 카탈로그를 분리한다. `MY_SPACE_DISABLED=true`로 중지하며 보관 자료와 구매 내역을 유지한다. 연결 지점, 사진 예산, 성격·에셋과 검증은 `MY_SPACE_IMPLEMENTATION.md`를 따른다.

## 스케치북

`sketchbook/`은 선생님 도구의 래스터 그림판이다. 이미지 불러오기(사진 깔기·도안 선화 추출), 선 레이어 기준 채우기, "선 안에만 칠하기"를 제공한다. 저장은 기기 IndexedDB만 쓰고 서버 API·Firebase는 쓰지 않는다. `TOOLS_DISABLED=sketchbook`으로 끈다. 사용법·한도·검증은 `docs/sketchbook.md`를 따른다.

## 교육과정 작업실 (스쿨마스터 대체)

`curriculum/`은 스쿨마스터의 교육과정·주간학습·평가·수업도우미·자료관리 기능 229개(설계도 v1.1 제1부)를 같은 메뉴 순서로 옮기는 모듈이다. 숨김 시험 중이며 메뉴·첫 화면 어디에도 링크가 없다.

- 화면: `/teacher/curriculum`. 로그인 없이 보는 시안은 개발 서버에서만 열리는 `/curriculum-preview`.
- 공개 범위: Firestore `featureAccess/curriculum`의 `{mode: off | allowlist | all, teacherUids}`. 기본은 off이고, 플랫폼 관리자는 off에서도 확인용으로 열린다. `CURRICULUM_DISABLED=true`는 관리자까지 모두 끈다.
- 구조: 차시 한 칸이 원자다. `engine.ts`가 학사일정 × 기초시간표 → 차시 → 시수표·진도표·주간학습을 계산하고 아무것도 따로 저장하지 않는다. 화면과 베리가 같은 계산기를 쓴다.
- 기능 표: `feature-rows.ts`(설계도 표 그대로)와 `features.ts`(탭·흐름 단계·핵심·지금 됨/다른 메뉴/준비 중·단계). 개수와 자리는 `curriculum.test.ts`가 지킨다.
- 엑셀: `xlsx.ts`(외부 라이브러리 없음) + `files.ts`(시수표·진도표·주간학습). 베리의 파일 링크 `/teacher/curriculum?download=hours`는 화면을 열어 그 자리에서 내려받게 한다. 서버에 파일을 쌓지 않는다.
- 베리: `berry-tools.ts`의 읽기 도구 4개(`find_schoolmaster_feature`, `get_curriculum_hours`, `get_curriculum_week`, `make_curriculum_file`). 공개 범위 밖의 선생님에게는 도구 목록과 분류표에서 아예 빠진다.
- 지금 자료는 시험용 예시 학급(`sample.ts`) 하나다. 실제 학급 자료를 붙일 때는 `server.ts`의 `planFor`와 화면의 계획 불러오기만 바꾼다. 원본은 Firebase, 관계 검색용 사본은 나중에 Supabase(베리)로 간다.

`attachments/`는 선생님이 베리 창·시간표·수업 일지에 붙이는 파일을 다루는 모듈이다.

- 올리기: 브라우저가 서명 URL로 Storage(`teacher-attachments/{uid}/{id}`)에 바로 올린다. 파일 본문은 Vercel을 거치지 않는다. 파일당 10MB, 녹음은 30MB, 원본만 보관하는 형식은 50MB. 베리 메시지 하나에 30개(`MAX_PER_MESSAGE`), 시간표·수업 일지 정리는 3개(`MAX_PER_DRAFT`). 여러 개를 고르면 브라우저가 4개씩(`UPLOADS_AT_ONCE`) 차례로 올리고 읽는다.
- 읽기: `POST /api/attachments/{id}/read`가 파일을 한 번 글로 바꿔 Firestore `teacherAttachments/{uid}/files/{id}`에 남긴다. **원본은 지우지 않고 보관한다**(R2 또는 Firebase, `store` 필드). 엑셀·HWPX·옛 HWP(`hwp.ts`)·글 파일은 서버가 직접 읽고, 사진·PDF는 모델이, 녹음은 받아쓰기가 읽는다.
- 정리: `POST /api/attachments/draft`가 읽은 글이나 직접 쓴 글을 시간표 칸 또는 수업 일지 줄로 만든다. 저장하지 않고 화면의 확인 단계로만 돌려준다.
- 베리: 대화 요청의 `attachments`(id 목록)를 `berry-panel/server.ts`가 읽은 글로 바꿔 `context.attachments`에 실어 보낸다(두뇌는 파일을 받지 않는다). 두뇌는 이 목록을 화면 맥락과 따로 읽으며, 요청 본문 20,000자 안에서 짧은 파일이 남긴 몫을 긴 파일이 쓴다. 대화에는 파일마다 `[첨부: 이름 · id]` 표시가 남고 id는 잘리지 않는다. 이어 읽기는 `read_attachment`(한 파일은 쪽 단위, 여러 파일은 `attachment_ids`로 앞부분), 목록은 `list_attachments`(업무 공간 메뉴).
- 끄기: `ATTACHMENTS_DISABLED=true`. `OPENAI_API_KEY`가 없어도 꺼진다. 모델은 `ATTACH_AI_MODEL`(없으면 `OPENAI_MODEL`), 받아쓰기는 `ATTACH_TRANSCRIBE_MODEL`(기본 `gpt-transcribe`).

## 나의 독서 책장

`reading-log/`은 학생 독서기록장(책장·기록·책갈피·문장 엽서·독서 베리·가족 QR·독서기록 숙제)이다. 학급별로 선생님이 켤 때만 열린다. 자세한 내용은 `reading-log/README.md`를 따른다.
