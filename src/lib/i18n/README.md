# i18n

Trilingual runtime for the app chrome, built on [`svelte-i18n`](https://github.com/kaisermann/svelte-i18n).

## Provenance

- **`locales/en.json`** is the **source of truth**. All keys originate here.
- **`locales/zh.json`** and **`locales/ms.json`** are an **unreviewed,
  machine-translated first pass**. They are provisional — treat copy as
  approximate until a human translator reviews it. Brand names (e.g.
  `common.appName`) are intentionally left untranslated.

All three catalogs MUST share exactly one key set. `scripts/i18n-check.mjs`
(`npm run i18n:check`) enforces this and fails CI on any drift.

> **Provisional translations.** `zh.json` and `ms.json` were produced as a
> machine-translated first pass during the full-app extraction (Plan 2) and are
> **not yet human-reviewed**. Treat them as approximate pending native-speaker
> review. `en.json` is the only authored copy.

## Namespaces

Copy is organised into per-domain namespaces. Current top-level namespaces:

- **Chrome / shared:** `common` (brand), `nav`, `account`, `theme`, `language`,
  `footer`, `loader`, `errorState`
- **Shared atoms (reused across features):** `actions` (save/cancel/…),
  `fields` (email/name/amount/…), `errors` (required/invalidNumber/…),
  `status` (booking / withdrawal / transaction-type / discount enum labels)
- **Customer areas:** `landing`, `legal.{terms,privacy,policy}`, `schedules`,
  `calendar`, `bookings.{list,detail,purchase,success}`, `bookingActions.*`,
  `passengers`, `wallets.*`, `transactions.*`, `withdrawals.*`, `profile`, `auth`
- **Admin areas:** `admin.users`, `admin.costs`, `discounts.*`

Reuse the shared `actions`/`fields`/`errors` atoms for plain common terms rather
than redefining them inside a feature namespace.

## Locale-aware formatting (FR12)

Dates, times, and money are rendered through stateless helpers in
[`format.ts`](./format.ts), re-exported from `$lib/i18n`:

```svelte
{formatMoney(amount, $lang)}        <!-- SGD by default, locale grouping -->
{formatCalendarDate(travelDay, $lang)} <!-- floating train/calendar day -->
{formatClockTime(slot, $lang)}        <!-- train wall-clock, unchanged -->
<EventTime value={tx.createdAt}
  reserve={reserveEventTime(formatEventDateTime(tx.createdAt, $lang, null))}>
  {formatEventDateTime(tx.createdAt, $lang, $viewerTz)}
</EventTime>
{formatSingaporeBusinessDate(bucketInstant, $lang)} <!-- accounting day -->
{formatNumber(count, $lang)}
```

These take the active locale explicitly (`$lang`) and use `Intl` — they never
read the process-global `$locale`, so they are SSR-safe like everything else
here. Use them instead of ad-hoc `toFixed()` / `toLocaleString()` for any
user-facing money or date value.

Choose the time semantics explicitly:

- **Events:** `formatEventDate`, `formatEventDateRange`, `formatEventDateTime`,
  and `formatEventTime` require the viewer zone as an argument. Use these for
  created/requested/synced/completed timestamps, activity and effective periods.
  Date-only labels use the viewer's day. Time labels append an en-US short zone
  name (PST/PDT, or GMT+5:30) only when the event's offset differs from Singapore.
- **Train times:** `formatCalendarDate` and `formatClockTime` preserve floating
  travel days and departures. Never convert them to viewer time.
- **Singapore business days:** `formatSingaporeBusinessDate` and
  `formatSingaporeBusinessDateRange` pin accounting labels to Singapore.
  Analysis, P&L, stats and invoice query/bucket boundaries remain Singapore days.
  Event timestamps on those pages still use the viewer zone.
  Invoice effective dates use `formatSingaporeBusinessEffectiveAt`: midnight
  renders the Singapore day entered in the picker, while an immediate change
  retains its time and an explicit translated Singapore label. History
  `createdAt` timestamps remain viewer events.

Import `viewerTz` from `$lib/time/viewer-store` and `EventTime` from
`$lib/time/EventTime.svelte`. Wrap event text, including translations that
interpolate a formatted instant, in `EventTime` with the original instant as
`value`. Pass zone-independent sizing text through the required `reserve`
property: format the same label with a null zone and apply `reserveEventTime`
(also exported by `viewer-store`) for clock/date-time labels. Date-only labels
need no zone suffix in their reservation. A hidden grid cell keeps this sizing
text after mount, including space for the longest GMT label, so the arrival of
PST/PDT cannot wrap a mobile row and move the content below it. Reservation text
is excluded from accessibility and never painted. The real label remains a
semantic `<time datetime="…">` element.

The root hook validates the `tz` cookie with `Intl`, puts it in request-local
data, and the root server layout returns it on every path. SSR and hydration
both start from that data. Only after mount does browser detection update the
store and persist a root-path, one-year, SameSite=Lax cookie (Secure on HTTPS).
Before body text can paint, the static inline bootstrap in `app.html` compares
the device zone with the cookie. A missing, invalid or stale cookie is repaired
and a critical CSS mask hides event text. This also handles a visitor whose
device zone changed since their last visit. Mount updates all store subscribers
before removing that mask after a Svelte tick. Existing CSP settings are
unchanged; the script and critical style follow the app's existing inline policy
and their static contents can be authorized with CSP hashes. No template nonce
placeholder is introduced: Cloudflare's static 404 fallback must remain renderable.
Mount cancels the bootstrap's three-second failsafe. If modules are blocked or
hydration never finishes, the deadline reveals the server-rendered text instead
of leaving every event hidden. A mount-time detection error also releases the
mask, and a `noscript` rule makes server text readable with JavaScript disabled.
In these degraded cases the text keeps the zone used for that server request
(the request's cookie, or Singapore if no valid zone was known). In particular,
JavaScript disabled plus a stale Singapore cookie on a Pacific device shows
Singapore times; browser-zone correction requires the application to mount.
The mutable override is browser-only; SSR never writes shared zone state.
Do not initialize it from `Intl` before hydration or write to it on the server.

Audit filters use viewer calendar days, adding one calendar day for the
exclusive end so daylight saving days can span 23 or 25 hours. Effective-period
pickers already submit the admin browser's local wall-clock as a UTC instant;
their payload conversion stays unchanged and their event labels now agree.
The transaction and withdrawal list date filters keep their existing Singapore
calendar-date wire contract. Their button says "Dates (Singapore)" when empty
and includes "(SGT)" with a selected range, keeping the filter row aligned.
The picker accepts a `zoneNote` description, associated with `aria-describedby`;
the selected range remains its accessible name. Its optional `id` belongs to
`Popover.Trigger`, allowing Escape to return focus to the same trigger.

## SSR-safety rule

The locale is **request-scoped**. Do NOT introduce process-global mutable
locale state on the server:

- Never call `locale.set()` on the server. The server render is driven by
  `event.locals.locale` (set in `src/hooks.server.ts`) → `$page.data.locale`.
- Always format with an explicit locale: `$_('nav.bookNow', { locale: $lang })`.
  `$lang` (from `$lib/i18n`) resolves to `$page.data.locale` on the server and
  to the picker's browser-only override on the client.
- `src/routes/+layout.ts` calls `waitLocale(...)` to warm the active catalog
  before first paint (no English flash). It never mutates the global locale on
  the server.

`setLocale()` (browser-only) is the single place that flips the active language:
it warms the target catalog, sets the persistence cookie, updates the override
store, syncs the svelte-i18n global, and updates `<html lang>`.

## How to add a key

1. Add the key (nested namespace, e.g. `account.profile`) to **`locales/en.json`**.
2. Add the **same** key to `locales/zh.json` and `locales/ms.json` with
   translations (machine translation is acceptable for the first pass).
3. Run `npm run i18n:check` to confirm the catalogs are in sync.
4. Reference it in markup: `{$_('account.profile', { locale: $lang })}`.
   For interpolation use `values`:
   `{$_('account.balance', { locale: $lang, values: { amount } })}`.
