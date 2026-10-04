# Infrastructure and media delivery report

Started 4 October 2026 from `eabddde4`. Implementation, local gates, Linux
startup verification and the physical Square cutover are complete. Public
writes were reopened after the owned production fixtures passed.
Private evidence is under the ignored `.migration-artifacts/infrastructure-media/`.
No credentials, image bytes, account identities or private dumps belong in Git.

## Database portability and TLS

1. **Restore cause:** `CREATE SCHEMA public` collided with the schema already
   present in a clean PostgreSQL. The restore now omits only that archive entry,
   uses an explicit archive list, one transaction and exit-on-error. It does not
   ignore arbitrary SQL failures or overwrite a populated target.
2. **Portable archive:** a consistent exported snapshot includes application,
   private rate/outbox, native auth and migration schemas. Provider `auth`/`net`
   and obsolete IGDB SQL cache are excluded. Own roles, schema/table/column
   grants and restricted function execution are reconstructed explicitly.
3. **Comparison:** source, isolated PostgreSQL and the new Square candidate
   agree for all 53 tables and their actual primary-key sets. Candidate contains
   35 native users and 35 profiles. Schema fingerprints cover constraints,
   indexes, sequences, policies, triggers, functions and migration ledger.
   The final frozen snapshot contained 36 native users and 36 profiles. All
   53 table counts, actual primary-key sets and schema fingerprints matched
   the final clean Square restore. Migration 0109 then added two private media
   tables, bringing the target to 55. There are zero invalid indexes or
   unvalidated constraints. The source remains untouched for recovery.
4. **Topology:** main PostgreSQL holds identity and product data. Independent
   catalog PostgreSQL holds public IGDB documents, entities, search and sync
   checkpoints. Redis is a shared hot cache; bounded L1 is per worker. There
   are no cross-database foreign keys or user records in catalog/Redis.

Every remote connection verifies TLS. Square main/catalog use separate CA,
client certificate and key settings. Source tooling has its own verified CA.
URL SSL options cannot replace `rejectUnauthorized: true`; paired mTLS fields
and PEM bundles are validated before connection. Push/offline tools share the
same helper. The untouched source, original Square database and candidate are
retained. Final cutover uses another empty database in the same Square instance.

## Passwords

5. **Policy:** Argon2id v19, 64 MiB, t=3, p=1, 32-byte output. Two active jobs,
   16 queued jobs and a five-second queue deadline bound work per process.
   Stored PHC parameters also have defensive upper bounds.
6. **Compatibility:** bcrypt 2a/2b/2y remains verifiable. Only a successful,
   verified credential login promotes legacy/weaker hashes. A compare-and-swap
   on account ID/provider/original hash prevents racing password changes.
   OAuth, unknown hashes and failed logins do not promote. Signup/reset assert
   actual PHC policy in DB tests. At cutover, credential accounts contained
   11 bcrypt hashes, zero Argon2 hashes, zero null hashes and zero unknown
   formats. The isolated Linux probe verified promotion and removed its account.

Windows hash p50/p95 was 70/91 ms and verify 77/101 ms in 12 samples. These
are development-machine measurements, not Square capacity. The production
startup probe repeated hashing, verification and native credential/session/logout
checks, including an isolated bcrypt promotion fixture removed afterward.
On the actual four-core Linux host, 12 samples gave hash p50/p95 377/1819 ms
and verify 255/1820 ms, with 302,862,336-byte process peak RSS. Cold/runtime
variation is included; the measurements are not a steady-state throughput SLA.

## Persistent catalog and cache

7. **Schema:** canonical `catalog.games` documents plus filter columns, aliases,
   accent folding, full-text and trigram indexes; generic named entities;
   durable query answers; lease-coordinated sync checkpoints. Roles are confined
   to catalog. Writes stop at 8 GiB to reserve 2 GiB of the 10 GiB database.
8. **Population:** 24,654 games after the measured resumable initial sync.
   Existing library/game IDs and discovery seed the catalog; gaps are fetched
   in bounded batches. Incremental keyset scans retain a high-water mark with
   overlap and checkpoint only persisted batches. The job has its own lease,
   runs at most ten minutes and resumes. It is disabled during cutover.
9. **Database size:** 153,491,123 bytes at validation, with no product/auth
   tables and zero malformed documents. This is a measured snapshot, not a cap.
10. **Game indexes:** 14,557,184 bytes at the same snapshot.
11. **Redis:** 232,882,272 bytes used, 233,012,168 peak in the later lookup
    benchmark. `maxmemory=0` is reported by the managed server: the application
    therefore enforces a 416 MiB data budget, a 432 MiB server-memory guard and
    80 MiB headroom below 512 MiB. Shared LRU, seven-day retention, 200,000-entry
    cap, compression and bounded 4 MiB decoded entries prevent unbounded growth.
    Provider memory accounting/external writers remain outside application control.
    L1 is 64 MiB/30,000 entries per worker. Cache only public IGDB information.
12. **Search:** exact names/aliases, prefixes, textual matches and trigram
    matches precede popularity. Accents and mild misspellings work. Filters,
    totals and empty-page behavior are preserved. On 16,781 documents, server
    SQL p50/p95 was 18.26/21.21 ms for `pokemon`, 21/29 for accented spelling,
    17/24 for `witchr`, 23/36 for `final fantasi`, and 10/13 for `zelda breath`.
13. **Game lookup:** five stored documents, zero IGDB calls: Windows-to-Square
    cold chain p50/p95 1009/1509 ms; another worker's Redis hits 147/160 ms
    (60 samples); L1 0.02/0.06 ms (60 samples). Cold measurement includes
    network, shared lease and synchronous benchmark publication; production
    cache fills are deferred. Do not confuse WAN timing with colocated Linux
    requests. Startup repeats catalog SQL and Redis readings on Square itself.

Shared IGDB admission allows four requests per 1100 ms, bounded waiting and
open-call leases. Sync deliberately uses one request per 1100 ms. Complete
queries use adaptive batches below the 4096-byte protocol limit, including
255-character slugs. Hashed v2 slug keys fit Redis key limits. Document hot
answers revalidate within two minutes of persistent sync. Raw IGDB answers are
also durable catalog data; no Next disk fetch cache is used for IGDB.

## CSP and Cloudflare

14. **Origin:** Cloudflare API confirmed resource monitoring enabled on
    `uloggd.com`, reporting to Cloudflare and logging host only. Its documented
    sampled report policy contains `connect-src 'none'`. With explicit user
    authorization, only `PUT /zones/{zone}/page_shield` was changed to
    `enabled=false`; reporting/path options were preserved. No Content Security
    Rules endpoint was modified. Subsequent readback confirmed disabled with
    the same reporting/path options. Fourteen authenticated production documents
    across desktop/mobile retained effective CSP and had no report-only header
    or browser policy violations. Eight public documents across both devices
    then passed without an operations header after reopening writes. The
    monitoring switch does not disable content rules.
15. **Effective policy:** this release adds document/RSC CSP with `base-uri
'self'; object-src 'none'; frame-ancestors 'self'` and explicit connect
    origins: same origin, blob, Turnstile, jsDelivr, configured media origin,
    historical Square Blob origin, IGDB images and Cloudflare Insights. No wildcard or unrestricted default
    script policy is introduced. Existing worker/image policies remain.
    The previous published artifact had no document CSP. The new production
    documents have the effective header. Browser comparisons found zero new
    console errors, zero CSP violations and zero failed connections. The two
    previous first-party HTTP 500s per device disappeared. Two invisible `NaN`
    console messages per device were traced to the Turnstile origin; these and
    its PAT HTTP 401 were already present in the baseline. They are recorded
    rather than claimed absent. Final public checks had zero first-party HTTP
    errors, zero new console errors and zero failed connections.

Primary references:
[monitoring settings](https://developers.cloudflare.com/client-side-security/reference/settings/),
[CSP report format](https://developers.cloudflare.com/client-side-security/reference/csp-header/),
[settings API](https://developers.cloudflare.com/api/resources/page_shield/methods/update/).

## Media measurements and behavior

16. **Old pipeline:** per-frame final-image decode, PNG intermediates and
    repeated view decoding. Browser model loading delayed opening crop and
    animated files bypassed crop. Banner geometry/presentation disagreed.
17. **New pipeline:** immediate original-file preview; server crop over every
    oriented frame; final AVIF/WebP analyzed from raw pixels in bounded blocks;
    direct views; exact duplicate inference reuse and versioned verdict proofs.
18. **Why GIFs remain slower:** every distinct published frame retains the
    existing multi-view inference policy. CPU inference still dominates on
    animated content. Encoding/cropping and model startup also contribute.
19. **Coverage:** the supplied 540x540 GIF has 50 frames/7,032,728 source bytes.
    Both measured pipelines made 150 classifier calls and published 1,417,812
    bytes with frame count, delays and loop intact. No frame sampling or
    reduced safety views were used to obtain the improvement.
20. **Controlled comparison:** same machine/fixture/warmed model, three forced
    real analyses each: old p50/p95 35,908/39,014 ms; new 27,476/27,635 ms.
    Improvement about 23.5%/29.2%, respectively. This small sample is not a
    production SLA. Separate synthetic 50/100-frame p50 was 13,232/26,518 ms.
21. **Memory:** controlled supplied-GIF peak old/new about 334/388 MiB. The
    new pipeline trades additional raw-buffer memory for fewer decodes. A
    near-limit 300-frame fixture fell from 832 to 623 MiB after block screening.
    Two concurrent near-limit jobs previously reached about 1284 MiB, so the
    selected default is one job per worker and Sharp concurrency two.
22. **Deployment recommendation:** the actual host reports a 4096 MiB budget,
    three workers with 682 MiB heaps and a 1024 MiB RSS recycle threshold.
    Keep one image job per worker, Sharp concurrency two, and deferred recycling
    during image jobs. Heap size is not total RSS; native buffers/model add
    memory. The supplied GIF was analyzed three times on Linux without verdict
    cache hits: p50/p95 27,552/28,126 ms, event-loop p95 105 ms, process peak
    RSS 571,092,992 bytes. Every run preserved 50 frames/delays/loop, made 150
    screening calls and produced 1,417,812 bytes. This is a startup workload,
    not a multi-user load test or proof of near-limit Linux concurrency.
23. **Fixed failures:** identical consecutive GIF frames no longer fail when
    native WebP combines them; logical frame delays/loop/alpha are preserved.
    Crop/progress uses one contract for desktop/mobile. Attempts and successful
    quota are separate; failures preserve the prior image. Current owned history
    reuses its policy proof. Upload errors are specific and in-place. Cancel,
    replacement, unmount, duplicate submission and interrupted streams are handled.

## Validation, remaining limits and recovery

24. **Gates:** lint, typecheck, architecture (763 modules/2266 edges/zero
    violations), provider independence, units (457 pass, one existing optional
    adult-regression-corpus skip), DB (232/232, no skips), and built browser
    suite (18/18 desktop/mobile). Browser flows include real animated avatar/
    banner crop and publication, static AVIF, immutable history reuse, URL
    cleanup, WebAuthn, TOTP and document/RSC policy. During real screening,
    authenticated session GET p95 was 109 ms desktop/111 ms mobile, 14/13
    samples, below the real shared request limit. Five maintenance HTTP cases
    passed, including unauthenticated ops-key denial. Source-to-local and
    source-to-Square candidate restore comparisons passed all 53 tables.
25. **Production gates:** Linux CI passed native bindings and isolated
    standalone resolution. Frozen-source restore and the actual Square startup
    probe passed before release. Main/catalog TLS verification, legacy password
    promotion, session/logout, original-GIF screening and cleanup all passed.
    Nineteen owned HTTP cases passed: library, private review/list/journey/session/
    draft, follow/unfollow, private-read denial, screened Blob upload and logout.
    Desktop/mobile documents passed CSP and baseline regression comparisons;
    fixtures and their uploaded object were removed. Linux catalog lookup
    p50/p95 was 3/4 ms, search 32/251 ms and Redis read 1/43 ms, 12 samples,
    zero IGDB requests (the direct Redis probe keys were cold). Human
    OAuth authorization cannot be fabricated by automation. Classifier errors
    and probabilistic false results remain possible; adult regression corpus
    was not supplied. No claim of 100% semantic NSFW accuracy is made.

26. **Rollback:** retain private checksum manifests, full original backup,
    previous verified deploy artifact, original host environment and untouched
    source. Before public writes on target, restore old artifact/environment
    together. After reopening writes, Square is authoritative: freeze and
    preserve its latest data before reversal; old bcrypt-only code is not
    compatible with newly created Argon2 credentials. Prefer a compatible
    forward fix. Never blindly revert to stale source or restore over live data.

After the public launcher repair, the eight-document public suite passed in
desktop/mobile without the operations key. A further authenticated repetition
passed the 17 HTTP/data/media cases before the hosting provider's Square Shield
blocked this machine's repeated browser traffic. That additional browser run
did not complete; the earlier completed 19-case suite and the final successful
public suite are the evidence used above. No edge protection was disabled to
bypass the provider limit.

The release artifact exceeded Square's 100 MiB upload cap after complete runtime
dependencies were included. Removing only optional source maps reduced the
actual private probe package to 94,433,159 bytes. Executables, models, native
bindings and dependencies were retained. The CLI also returned zero on HTTP 413
and upload timeout; delivery now uses the official multipart API with explicit
success acknowledgement and a five-minute upload deadline. Four local protocol
cases checked success, HTTP 413, API failure and restart failure.

Square sources its generated environment as shell code. PEM fields must retain
shell quotes around spaces and literal newline escapes; sending unquoted PEM
causes startup errors. Their representation was corrected with exact API
readback. Public restart also exposed differences between the standalone
launcher and Next when quotes were inherited. The common TLS reader now accepts
shell-quoted PEM, and the launcher validates/normalizes it before forwarding
certificates to Next, push and catalog processes. Four targeted TLS tests passed,
including quoted/escaped CA equivalence and fail-closed malformed material.
Verified TLS remained required and both production connections passed. Final
public checks passed after the launcher repair; process RAM was 483.69 MiB at
the observed snapshot, not a peak/load-test measurement.

Automatic deployment is held during final report/CI verification and restored
afterward. The production runtime verification and maintenance flags are off;
catalog sync is enabled. Mechanical formatting remains a separate commit.
