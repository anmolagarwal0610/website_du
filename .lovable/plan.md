# Plan

## 1. Unarchive: no notification, keep original position

**Root cause.** When `restoreCaseStatus` updates the row, the `updated_at` trigger bumps the timestamp. That does two things:
- The case jumps to the top of every `order by updated_at desc` list (Recent Activity, Cases).
- `NotificationBell` polls cases, compares `updated_at` against the per-user `lastSeen` timestamp, and fires a "Ready" notification whenever a Ready case has a newer `updated_at`. The bumped timestamp re-triggers that.

**Fix.** Snapshot `updated_at` when archiving, restore it on unarchive so the row looks untouched.

Steps:
- DB migration: add `cases.pre_archive_updated_at timestamptz`.
- `updateCaseStatus(caseId, 'Archived')` in `src/api/cases.ts`: when capturing `pre_archive_status`, also capture current `updated_at` into `pre_archive_updated_at`.
- `restoreCaseStatus` in `src/api/cases.ts`: read `pre_archive_updated_at`; in the restore `UPDATE`, set `updated_at = <snapshot>` and clear both snapshot columns. Because the `updated_at` trigger overrides explicit values, swap this single call for a Postgres RPC `restore_case_status(case_id uuid)` (security definer) that performs the update with the trigger temporarily bypassed (`SET LOCAL session_replication_role = 'replica'` inside the function) and returns the updated row. Falls back to inferred status if no snapshot exists (legacy archived cases).
- No frontend changes needed in `NotificationBell` / `Cases` / `RecentActivity` — preserving `updated_at` is sufficient for both ordering and notification suppression.

Edge cases:
- Legacy already-archived cases (no snapshot): keep current behaviour (bump to now) — acceptable and unavoidable without a snapshot.
- Realtime UPDATE still fires on unarchive (status changes), so the list refreshes, but the row stays in place because order key is unchanged.

## 2. Tabbed per-file graph modal (Sankey + Cr/Dr Timeline)

**Source data.** Result zip now also contains `poi_flows_per_file_timelines/timeline_<filename>.html`, mirroring the existing `poi_flows_per_file_sankeys/sankey_<filename>.html` convention.

**Extraction (`src/pages/app/CaseAnalysisResults.tsx`).**
- Add `timelineHtml: string | null` to the per-file summary type (alongside `sankeyHtml`).
- Mirror the existing sankey loader: scan `poi_flows_per_file_timelines/`, parallel-extract HTML, build a `timelinePerFileMap` with the same normalization (`originalWithUnderscores` → `originalBaseName` → prefix fallback) so naming differences between sankey and timeline files don't break matching.
- Attach `timelineHtml` to each `fileSummaries[i]`. Keep the existing condition (row is shown if any of raw/summary/sankey/timeline exists — extend to include timeline).

**Modal (`src/components/app/FileSankeyModal.tsx`).**
- Rename to `FileGraphModal` (or keep filename, just change internals — choosing to keep the filename to avoid touching imports; only export name and content change).
- Remove the top "Sankey Graph - {fileName} · X of Y" title row. Replace header with: dialog title hidden (sr-only for a11y), a `Tabs` component with two triggers — "Sankey Graph" (default) and "Cr/Dr Timeline Graph" — and the existing action cluster (Download, Close) on the right. Counter "X of Y" moves next to the tabs (small muted text), Prev/Next footer unchanged.
- Two `TabsContent` panes, each rendering an `HTMLViewer`:
  - Sankey pane heading: `Sankey - {fileName}` (kept).
  - Timeline pane heading: `Cr/Dr Timeline - {fileName}`.
- Props: add `timelineHtml: string | null`, `onDownloadTimeline: () => void`. Active tab drives which Download handler runs. If a tab's HTML is missing, render an empty-state inside that pane and disable its Download.
- Keyboard nav (← →) continues to switch files, not tabs.
- Active tab persists across file navigation within the modal session.

**Trigger sites in `CaseAnalysisResults.tsx`.**
- The per-row "Graph" button currently filters `filesWithSankey`. Change to `filesWithGraphs = files.filter(s => s.sankeyHtml || s.timelineHtml)` so timeline-only files are reachable.
- Pass `timelineHtml` and a `downloadIndividualFile("poi_flows_per_file_timelines/timeline_<...>.html")` callback (resolve actual zip path via the same map used for sankey) into the modal.
- Default active tab = "sankey" if `sankeyHtml` exists, else "timeline".

**Non-goals / preserved behaviour.** No changes to main graphs, fund-trail, summaries, fundtrail-data persistence, downloads zip, or any other flow. Existing Sankey download path unchanged. `HTMLViewer` (refresh / fullscreen / iframe controls) is reused as-is for both tabs.

## Files touched

- `supabase/migrations/<new>.sql` — add column + `restore_case_status` RPC.
- `src/api/cases.ts` — archive snapshot; restore via RPC.
- `src/integrations/supabase/types.ts` — auto-regenerated post-migration.
- `src/pages/app/CaseAnalysisResults.tsx` — timeline extraction, modal wiring.
- `src/components/app/FileSankeyModal.tsx` — tabbed layout, timeline prop.

## Clarifying questions

1. Download button while on the Timeline tab — download just the timeline HTML, or both timeline+sankey? (Plan assumes: downloads whichever tab is active.)
2. If a file has a sankey but no timeline (or vice versa), should the missing tab be hidden entirely or shown disabled with an empty state? (Plan assumes: shown disabled with empty state, so the user understands it's expected to exist.)
