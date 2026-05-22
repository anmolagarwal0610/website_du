## 1) Restore the X (remove) button for previously uploaded files

**Why it disappeared**: `src/pages/app/CaseUpload.tsx` (lines 1097–1101) passes `lockedFileNames` to `FileUploader` containing every pre-existing file. `FileUploader.tsx` hides the X button and Unmerge button for any file in that set (lines 600–625). The lock was originally added so the merge hierarchy from the previous result couldn't be edited, but it also unintentionally blocks deletion.

**Fix**: In `CaseUpload.tsx`, stop passing pre-existing files in `lockedFileNames` so the X button is rendered for them. (Keep merge/unmerge protection by also rendering a separate, lighter lock for merge-related controls only — but practically: just remove the lock entirely; the merge edit UI for pre-existing files isn't critical and the user explicitly asked to remove files.)

**Deletion already works end-to-end**: lines 769–791 already diff `originalDbFiles` against the remaining pre-existing files and call `deleteCaseFile()` for the removed ones BEFORE the new analysis job is queued. No extra wiring is needed.

**No other behavior changes**: pre-existing files still skip page counting, still don't count toward usage, and the "Already Processed" badge stays.

## 2) Make notifications truly real-time and backfilled

**Symptoms reported**: No new entry in the notification list, no red dot, no sound — even with the tab open. Should also work after logout/login.

**Root-cause review of `src/components/app/NotificationBell.tsx`**:
- Realtime publication on `cases` is enabled and `REPLICA IDENTITY FULL` is set (verified). So the channel can deliver.
- Two practical gaps:
  a. The bootstrap that creates a `lastSeen` timestamp only runs **once per user session** (`bootstrappedRef`). On a brand-new install there is no `lastSeen`, so the code seeds sigs and writes `lastSeen=now` — but if anything else fails (e.g., channel never subscribes), the user never gets notifications.
  b. There is no observability or fallback if the WebSocket channel fails (`CHANNEL_ERROR`, `TIMED_OUT`, browser throttling background tabs).

**Fix plan for `NotificationBell.tsx`** (single file, isolated change):

1. **Subscribe with status handling + auto-reconnect**
   - Capture the `.subscribe((status) => { ... })` callback. On `CHANNEL_ERROR` / `TIMED_OUT` / `CLOSED`, remove the channel and re-create it after a short backoff (1s, 3s, 10s, capped).
   - On `SUBSCRIBED`, immediately run a "catch-up" fetch (see #3) in case events were missed during the gap.

2. **First-run seeding done right**
   - On mount with no stored `lastSeen`, set `lastSeen = now()` so subsequent updates are correctly considered "new". Do NOT seed every existing Ready case into `notifiedSigsRef` (that was masking the dedup signal). Instead, seed only sigs of cases that already exist in `localStorage` as notifications.

3. **Polling fallback (always-on safety net)**
   - Every 30s while the tab is open (and immediately on `visibilitychange → visible`), call `getCases()` and, for any case with `creator_id === uid`, `status === "Ready"`, and `updated_at > lastSeen`, call `addNotification(c)`. Dedup via existing `notifiedSigsRef` so realtime + polling never double-notify.
   - This guarantees notifications even if the WebSocket is blocked by the network or the browser throttles background tabs.

4. **Login-time backfill**
   - On every mount where `user.id` is known (not gated by `bootstrappedRef`), run one immediate catch-up using the same logic as #3. This covers the "user was signed out when the case became Ready" case.

5. **Sound + red dot reliability**
   - Keep current `audio.play()` with try/catch (autoplay policy may reject before first user interaction — accepted limitation).
   - Red dot already keys off `unreadCount`; once #1–4 deliver items, it lights up automatically.

6. **Cross-tab `lastSeen`**
   - Continue updating `lastSeen` on every `addNotification` and also on each polling tick so other tabs and future sessions stay in sync.

7. **Logout cleanup**
   - On user change to `null`, tear down the channel and polling interval (already partially done — make explicit).

**No changes** to: database schema, RLS, edge functions, dashboard realtime (`RecentActivity` is unaffected), the bell's UI, the audio file, or any other component.

## Technical details

Files touched:
- `src/pages/app/CaseUpload.tsx` — remove the `lockedFileNames` prop value for pre-existing files (or pass `undefined`).
- `src/components/app/NotificationBell.tsx` — rework subscription lifecycle, seeding, and add 30s polling + visibilitychange catch-up.

Verification steps after build:
1. Open Add Files dialog on an existing case → confirm X appears on each "Already Processed" row; clicking it removes the row from the list and submitting kicks off a re-run that deletes those `case_files` rows (existing log: `🗑️ Deleting N removed files BEFORE additions`).
2. With app open in foreground, manually flip a case to `Ready` in the DB (or finish a real run) → notification appears within ~1s (realtime) and at worst within 30s (poll). Red dot lights up; sound plays if user has interacted with page.
3. Log out, flip a case to `Ready`, log back in → notification appears immediately on mount via backfill.
4. Background tab for several minutes while a case completes → on focus, `visibilitychange` triggers catch-up and any missed Ready cases appear.

No regressions expected in: dashboard recent activity, archived cases handling, case detail page, results viewer, location permission flow.
