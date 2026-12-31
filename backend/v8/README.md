# Timber sessions v8 · staged release plan

**Candidate for isolated testing.** Pages does not run SQL. The checked-in `index.html` selects `data-session="rest"` on `js/cloud.js`. The same file supports `data-session="v8"`. No enrollment or automatic cutover is part of this branch. Never apply the archived v5 SQL alongside this protocol.

## Contract

* PostgREST exposes three authenticated security-invoker RPCs. Keep `te_v8` out of the exposed schemas. Only the narrowly granted private implementations run with migration-owner rights, with an empty search path. They derive identity from `auth.uid()` plus the signed `session_id` in `auth.sessions`. Admin status comes from `app_metadata`. Ignore user-editable metadata. Browser roles have no direct access to lease rows.
* An operator enables an account with a private row at epoch 0. Before its first claim, legacy writes remain possible. An authenticated `POST /rest/v1/rpc/te8_claim` takes no arguments, locks and rotates the enrolled account's lease and returns the latest committed snapshot atomically. Concurrent open order is database lock order. A different tab sharing an Auth JWT receives a different game token. An unenrolled account gets only `{"mode":"rest"}`. A missing RPC (404 PGRST202) is eligible for REST only during first negotiation. A network error, ambiguous claim, invalid reply or failed session operation is never converted to a direct save. Inspect `TE.Cloud.protocol` for the negotiated mode and `TE.Cloud.active()` for local readiness.
* Opening the URL in a new tab or duplicating a tab in Chromium is a fresh entry. In contrast, F5 and Ctrl+R use `te8_resume(p_epoch)` for the history entry's previous owner. The server requires the same Auth session and game epoch, takes the row lock and rotates the owner within that transaction. A newer login invalidates that reload even if the old tab missed the broadcast. A known displaced entry shows the lock immediately without a request. Its history marker contains only a lost flag. Active entries remember only account ID and epoch. No game token is copied. Reload never retries an unsuccessful resume as a claim or REST write. Intentionally opening a separate game is still possible.
* `te8_session(p_op,p_epoch,p_token,p_seq,p_save)` serializes heartbeat, save, close and confirmed reset against the same row. Every mutation must increase the sequence. An older epoch/token is stale regardless of the arrival order. Close includes the final snapshot where possible. Reset requires a distinct signed password session for the same user within 120 seconds. The accepted era and income multiplier come from the stored town (nested era first). Completion cannot be undone by normal saves. The server does not reproduce every economic event. A new tab receives the last committed settlement, never speculative or unacknowledged work.
* The before-statement barrier orders direct writes and first claim with a shared row lock. An enrolled account's legacy save/upsert/update/delete returns HTTP 409 after the first claim, even after expiry or close. Reads retain their RLS. Legacy clients have no game token, cannot be made to freeze remotely by SQL and must be retired before enrolling their users. There is no way to accept their unversioned saves and guarantee protection from delayed writes. Unenrolled accounts retain the original save protocol.
* Feedback remains an independent RLS service. Legacy submissions keep working. Signed-in v8 clients send a separate ephemeral proof in X-Client-Info on feedback writes, rejected on takeover. Unmarked feedback is intentionally allowed under existing RLS. It cannot update game progress. Storage uses its original policy and a heartbeat before upload/delete. Already submitted file operations cannot be canceled. Neither game proof is persisted in saves, storage or broadcast.
* Heartbeats target 5 seconds. After 12 seconds without recent confirmation local mutation and simulation pause. When hidden the existing background ticker continues. Focus, reconnect and thaw only verify the old lease. Only an explicit new entry may claim. Known network downtime is excluded from elapsed time. A frozen process can display a takeover only when scheduled. A 90-second lease without renewal requires reopening. The final pagehide request is best effort (over 60,000 bytes sends close only). A crash or immediate takeover can lose work since the last committed save. Reopening does not accrue time for a closed game. Game logout closes the lease and clears local credentials without globally signing out other devices.

## Reproduce without a linked project

Run in a clean checkout with history, Node 24, pg 8.23.1, Playwright 1.62.1, puppeteer-core 24.38.0 and Chromium. Keep dependencies outside the site. Set CHROMIUM and CHROMIUM_PATH if needed. Use unprivileged PostgreSQL 17 binaries on PATH for the first suite. The stack suite uses Docker with cached postgres:17.6-alpine, supabase/gotrue:v2.177.0 and postgrest/postgrest:v13.0.5 images. It creates an isolated network, random fixture credentials and loopback ports. It accepts no project identifier or external DSN. A local CORS gateway and the real client exercise the Pages subpath. The browser fixtures change the deployment flag and substitute only local endpoint and dummy client key. The application DDL in tools/fixtures/session-schema.sql is normalized metadata only. No player records, production credentials or hosted services are needed.

```sh
node tools/check_sessions.js --browser --realtime
xvfb-run -a node tools/check_session_stack.js --realtime
xvfb-run -a node tools/check_session_stack.js --tabs
node tools/check_release.js
node tools/check_feedback.js
node tools/check_feedback.js --staged
TE_SESSION_TEST=v8 node tools/check_guild_ui.js
python3 tools/check_cumulative.py
```

The separate `--tabs` scenario requires xdotool and an isolated Xvfb display with a clean English Chromium profile and horizontal tabs. Use a dedicated virtual screen because the test sends native browser shortcuts there. It enters a local URL with Ctrl+T and Ctrl+L, invokes Duplicate from the real tab strip, reloads both owners, and forces a takeover before a heartbeat. It also exercises disconnection, an in-flight save, production and the cloud save button. It never opens a production account.

For native visibility the stack test launches a separate headed browser without Playwright focus emulation. Use an isolated display, e.g. Xvfb on Linux. The optional `--advisors` requires local port 54322 and Supabase CLI 2.122.1 (supports `db advisors --db-url`), using the temporary database password via environment only. Default runs use random loopback ports. The stack is disposable and its logical backup is in memory, never a real backup for deployment.

## Isolated verification record

These are observations on a local synthetic stack. They do not certify hosted infrastructure. Byte counts refer to the UTF-8 JSON request body as received by the local gateway, without headers. Timestamps, map changes and sequence numbers affect size.

| Scenario | Result |
| --- | --- |
| Native new tab and Duplicate after the reload fix | Chromium with a shared profile, Ctrl+T and Ctrl+L. The first tab froze and rejected saves in a 2.098 s check. Duplicate inherited the tab marker, took ownership, and a delayed write was rejected in a 1.915 s check. Both checks include 450 ms verifying the simulation remained stationary. The new owners accepted zoom and the save button. Logs and coins changed from 194/509 to 192/512, then from 182/527 to 180/530. |
| Reload regression | Before the correction Ctrl+R in a displaced tab advanced epoch 2 to 3. Afterward both F5 and Ctrl+R retained 2. The active tab reloaded and resumed production. F5 before notification of a separate login was denied by the database. Twelve SQL races paired reload with fresh entry. Two overlapping browser loads produced just one active game. |
| Two simultaneous claims, delayed save, competing close | PostgreSQL 17.12 passed 20 claim races. Only the highest committed epoch could write. A claim behind a pending accepted write loaded that write. |
| Real GoTrue and PostgREST, Chromium at /timber-empire/ | The repeat after the fix measured 2.339 s across profiles and 1.348 s within a profile. An earlier run under parallel test load reached 7.138 s across profiles. Includes a 250 ms freeze assertion after observing the committed claim. No button or automatic reclaim. |
| Visibility and expiry | A separate headed Chromium continued for 63.98 s of simulation over 63.97 s elapsed with a hidden tab. Logs went from 198 to 146 and coins from 503 to 581. A separate test without renewal found the lease valid at 89.75 s and expired at 90.67 s. |
| Existing industrial town | Entered, bought coal, saved, reloaded and closed. Save was 2,919 bytes and the observed close with snapshot was 2,922 bytes. Another browser context restored the trade and multiplier. The completed first era remained accessible. |
| Page close under load | One run timed out after 16 s waiting for a closed lease. The next two runs recorded both save and close at the local gateway. Do not rely on delivery of the final request. New entry fences previous writes immediately even when close never arrives. |
| Oversize industrial town | Synthetic regrowth tile deltas produced a 68,871-byte save via the game encoder. After acknowledgement the next autosave was held at the gateway. Chromium closed with a 102-byte close-only command. A new GoTrue login claimed the exact confirmed JSON. The delayed autosave returned stale and left that JSON unchanged. This tests the size threshold, not a guarantee that pagehide fires. |
| Compatibility and restore | Repeated install and rollback, 13 original policies, legacy feedback and save paths, JWT rotation, authority isolation and restore of the synthetic dump into a separate database passed. No local CLI security findings at warning level or higher. |

## Operator gate

1. Verify a separate encrypted, access-restricted owner-controlled backup and rehearse a restore into an isolated target. Validate Auth, record counts, grants, policies and private save fingerprints there. Account separately for Storage objects. Never copy live data into Git, browser fixtures or a shared evidence bundle. A backup inside the same database alone is insufficient.
2. Compare current deployed metadata, RLS and privileges to the fixture. Inventory privileged and suspended writers. Ensure session claims contain session_id and password AMR, the owner can read auth.sessions, te_v8 is unexposed and none of the planned names collide. Confirm all three RPCs including te8_resume are present before activating the new client. Stage on a separate hosted Supabase test project with synthetic accounts first. Test gateway CORS, JWT rotation, ACLs, advisors, Storage attachments, two devices, refresh, offline and rollback there.
3. With explicit approval install [the transaction](20261231120202_timber_session_v8.sql) alone. There are initially zero enabled accounts. Verify baseline saves and feedback with test users. Deploy only the tested v8 switch and cache-busted client when the RPCs are visible. Check that the default response is REST before enrollment.
4. Drain active and cached writers for each cohort, verify a final accepted save and confirm a reload plan. The operator uses a bound UUID belonging to a consented test account first. The table lock orders the creation of the first private row against transactions that began before enrollment. Do not bulk-enroll or reset a positive epoch.

```sql
begin;
set local lock_timeout='3s';
lock table public.game_saves in share row exclusive mode;
insert into te_v8.leases(user_id) values ($1::uuid) on conflict do nothing;
commit;
```

5. Verify both browsers against the same test account, rejected stale and legacy writes, intact snapshots and ordinary feedback. Check the separate unenrolled control still uses REST. Expand only after operator review. The switch alone is insufficient once any account has claimed.
6. Rollback requires draining all writers and preventing old clients from resuming, including delayed requests and suspended devices. Run [rollback.sql](rollback.sql) as the owner. It refuses active leases, removes only the v8 functions, triggers and private game leases and leaves the latest saves, Auth sessions, feedback, policies and grants intact. Restore the paired REST index/client by ordinary Git revert, verify the API cache and test login and re-save. Never replace live saves with the rehearsal dump. Expiry alone is not proof of drained writers.
