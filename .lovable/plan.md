
## Changes

### 1) Non-blocking login telemetry

**`src/pages/SignIn.tsx`**
- Remove the `await new Promise(...)` geolocation block from the sign-in flow.
- After `signInWithPassword` succeeds, fire `supabase.functions.invoke("log-login", { body: { locationGranted: false, locationError: "pending_user_choice" } })` without `await` (fire-and-forget) so the edge function runs in the background and the user is navigated to `/app/dashboard` immediately.
- No geolocation prompt during login.

**`src/components/app/LocationPermissionBanner.tsx`** (new)
- Subtle dismissible card/banner shown on the logged-in app shell (rendered inside `AppLayout`) that asks "Share precise location for added account security" with **Allow** / **Not now** buttons.
- Show logic:
  - Check `navigator.permissions.query({ name: "geolocation" })` if available.
  - Hide if state is `granted` or `denied`, or if the user has dismissed in this session (`sessionStorage` flag `loc-perm-dismissed`).
- On **Allow**: call `navigator.geolocation.getCurrentPosition`, then fire-and-forget `supabase.functions.invoke("log-login", { body: { latitude, longitude, accuracy, locationGranted: true, source: "post_login_prompt" } })`. Hide banner.
- On **Not now**: set sessionStorage flag, fire `log-login` with `locationGranted: false, locationError: "user_dismissed"`. Hide banner.
- All invocations fire-and-forget — never block UI.

**`src/components/app/AppLayout.tsx`**
- Mount `<LocationPermissionBanner />` once near the top of the app content area so it appears after login on any authenticated route.

### 2) Fixed Google Maps link + dynamic timezone

**`src/components/app/LoginHistoryDialog.tsx`**
- Replace the map URL with the current recommended format:  
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`  
  (this is Google's documented Maps URL API and works reliably across desktop/mobile.)
- Replace the hardcoded date format with timezone-aware formatting:
  - Use `Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZoneName: "short" }).format(new Date(log.created_at))`.
  - This automatically renders e.g. `May 19, 2026, 7:42 PM IST` for an India user, `PDT` for a US user, etc. — no hardcoding.

## Out of scope
- Edge function `log-login` stays as-is; it already accepts the same payload shape.
- No DB schema changes.
