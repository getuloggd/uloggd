# Infrastructure and media delivery report

Started 4 October 2026 from `eabddde4`. Implementation and local gates are
complete; production cutover and Linux startup measurements remain pending.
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
   There are zero invalid indexes or unvalidated constraints. These are rehearsal
   counts; final frozen-source counts must be recorded at release.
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
   actual PHC policy in DB tests. Final production hash counts remain pending.

Windows hash p50/p95 was 70/91 ms and verify 77/101 ms in 12 samples. These
are development-machine measurements, not Square capacity. The production
startup probe repeats hashing, verification and native credential/session/logout
checks, including an isolated bcrypt promotion fixture removed afterward.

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
    Rules endpoint was modified. Readback confirmed disabled. Three production
    documents then had no report-only header or browser policy violations.
15. **Effective policy:** this release adds document/RSC CSP with `base-uri
    'self'; object-src 'none'; frame-ancestors 'self'` and explicit connect
    origins: same origin, blob, Turnstile, jsDelivr, configured media origin,
    IGDB images and Cloudflare Insights. No wildcard or unrestricted default
    script policy is introduced. Existing worker/image policies remain.
    The previous published artifact had no document CSP: effective production
    document CSP and post-deploy console/request regression checks are pending.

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
22. **Deployment recommendation:** retain the existing 3072 MiB host budget,
    three workers with 512 MiB heaps and 768 MiB RSS recycle threshold, defer
    recycling during image jobs, and measure actual Linux workload before
    increasing concurrency. Heap size is not total RSS; native buffers/model
    add memory. Linux timings and RSS still need the production startup proof.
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
25. **Remaining gates:** Linux standalone package verification, frozen-source
    final backup/restore, actual Square startup measurements, effective live
    document CSP, owned production fixture smoke tests and final release. Human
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

Automatic deployment is held with `ULOGGD_DEPLOY_HOLD=true` while CI builds and
checks the release artifact. Final restore and runtime probes happen before
public writes are reopened. Mechanical formatting is a separate commit.
