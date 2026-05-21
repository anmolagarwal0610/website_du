
## 1) Notification bell in app header

**New component: `src/components/app/NotificationBell.tsx`**
- Bell icon button placed in `AppLayout.tsx` header, immediately to the LEFT of `<LanguageToggle />`. Styled to match existing header icon buttons (ghost variant, same size as `LanguageToggle` / `SidebarTrigger`).
- Uses `lucide-react` `Bell` icon.
- Red dot indicator (small `bg-destructive` 8px circle, top-right of the bell) shown when there are unread notifications.
- Click opens a `Popover` (shadcn) anchored under the bell — small width (~360px). Theming uses semantic tokens (`bg-popover`, `border`, `text-foreground`), no hardcoded colors.

**Popover content**
- Header row: "Notifications" title.
- Scrollable list area sized to show ~4 items, rest scrolls (`max-h-[~320px]`, native `overflow-y-auto` — per memory, no Radix ScrollArea on dynamic max-h).
- Each item: case color dot, line 1 = `Case "{name}" is ready for analysis.`, line 2 = relative timestamp. Unread items get a subtle accent (left border or bg-muted/50) and a small red dot.
- Clicking an item: marks it read, closes popover, navigates to `/app/cases/{id}/results`.
- Empty state: muted "No notifications yet".
- Footer: small ghost "Clear all" button (only shown when list is non-empty).

**Notification source / state**
- Subscribe via Supabase Realtime to `cases` UPDATE events (similar to existing `dashboard-case-updates` channel) at the layout level so it works on every page.
- Trigger condition: a case row transitions to `status = 'Ready'` (compare against previously seen status in an in-memory map keyed by case id; initial seed = current statuses fetched once on mount via `getCases()` so we don't fire for pre-existing Ready cases on first load).
- Only notify for cases the user owns (RLS already restricts the subscription payload, so no extra filter needed; we still guard with `creator_id === user.id` defensively).
- Persistence: store notifications in `localStorage` under key `notifications:{userId}` as an array of `{ id, caseId, caseName, createdAt, read }`. Cap at 50. This avoids any DB schema change and satisfies the "show last N + Clear all" UX. New notifications prepend; Clear all wipes the array.
- Cross-tab sync via a `storage` event listener.

**Sound**
- Add a short subtle "dot" sound file at `public/sounds/notification.mp3` (small chime). Played via `new Audio('/sounds/notification.mp3').play()` when a new notification is added. Wrapped in try/catch to ignore autoplay-policy rejections.
- I'll generate/source a small (<20KB) royalty-free soft tone for this.

**Header wiring**
- In `AppLayout.tsx`, insert `<NotificationBell />` before `<LanguageToggle />` inside the right-side flex group.

## 2) Archived cases handling

**Dashboard Recent Activity (`src/components/app/RecentActivity.tsx`)**
- Filter out `status === 'Archived'` cases before slicing the top 10.
- Empty state stays as-is.

**Dashboard realtime (`src/pages/app/Dashboard.tsx`)**
- No change needed; the filter inside `RecentActivity` handles it after the realtime state update.

**Archived case detail page**
- Investigate `src/pages/app/CaseDetail.tsx` — the "Results will appear here once analysis is complete." message is currently shown based on a status check that excludes `Archived`. Update the logic so that when `status === 'Archived'` AND `result_zip_url` (or `previous_result_zip_url`) is present, the page renders the results viewer exactly like a `Ready` case (reuse the same code path used for `Ready`). If neither URL exists, keep the current empty message.
- Ensure the "Add/Remove Files" and "Apply Changes" CTAs behave normally for archived cases (no scope change requested — just confirm they aren't blocked by an archived check; if they are, leave them as today since the user only asked for view access). I'll verify and call this out if the current behavior already gates these CTAs.

## Out of scope / not changing
- No DB schema changes (notifications stored client-side per user).
- No edge function changes.
- No change to how cases become "Ready" — purely consuming the existing status transition.
- No archive/unarchive UI changes; only view behavior.

## Technical notes
- Realtime subscription is added in `AppLayout` so notifications work from any in-app route. We unsubscribe on unmount.
- The seen-status map is initialized from a one-time `getCases()` fetch so refreshing the page on an already-Ready case does not re-trigger a notification.
- `localStorage` keyed by `user.id` so notifications are per-account on shared browsers.

## Clarifying question
- Should notifications also be triggered for cases owned by the user but transitioned to Ready via background processing while they were logged out (i.e., do we want to "backfill" missed Ready events on next login)? Default plan: NO — only show notifications for transitions observed while the app is open. If you want backfill, I can store a `lastSeenAt` timestamp and synthesize notifications for any case with `status='Ready'` and `updated_at > lastSeenAt` on app load.
