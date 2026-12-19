# Installable app (PWA)

The student portal can be installed on a phone or computer and opens like an app,
without the browser bar. It is the same website: there is nothing to publish to an
app store, and updates reach installed copies automatically.

## Installing it

Installing needs the live site over HTTPS (or `localhost` when testing).

**Android (Chrome, Edge, Samsung Internet)**
1. Open the site and sign in.
2. Tap the browser menu (⋮), then **Install app** or **Add to Home screen**.
   Chrome may also show an **Install** prompt at the bottom of the screen.
3. Open **Swaraanjanam** from the home screen. It starts on the student dashboard.

**iPhone and iPad (Safari)**
1. Open the site in **Safari** (other iOS browsers can't install apps on older iOS).
2. Tap **Share** (the square with an arrow), then **Add to Home Screen**, then **Add**.
3. Open **Swaraanjanam** from the home screen.

**Computer (Chrome or Edge)**
Click the install icon at the right of the address bar, or menu → **Install Swaraanjanam**.

Removing it is the same as any app (long-press → Remove / Uninstall).

## What's in the app

| Piece | File |
| --- | --- |
| Manifest (name, colours, icons, start page `/dashboard`) | `src/app/manifest.ts` → `/manifest.webmanifest` |
| Icons from the academy logo (192, 512, maskable 512, Apple 180) | `public/icons/` |
| iOS metadata, theme colour | `metadata` / `viewport` in `src/app/layout.tsx` |
| Service worker | `public/sw.js`, registered by `src/components/pwa/service-worker-registrar.tsx` |
| Offline page | `src/app/offline/page.tsx` |
| "You're offline" banner | `src/components/pwa/connectivity-banner.tsx` |
| Push payload contract | `src/lib/notifications/push.ts` |

The service worker is registered only in production builds (`npm run build && npm start`),
so `npm run dev` is never served stale files. `/sw.js` is sent with `Cache-Control: no-store`
(`next.config.ts`) so a new version is picked up on the next visit.

## Offline behaviour and what is cached

Cached on the device:
- the built CSS/JS under `/_next/static/` (file names change with every build),
- the app icons, the logo, the manifest and the `/offline` page.

Never cached:
- any page's HTML or the data that fills it (dashboard, courses, recordings, billing),
- `/api/*`, Server Actions and every non-GET request (sign-in, uploads, submissions, payments),
- anything from another site: Firebase, Cloudinary, Razorpay, YouTube, Google.

So no private student data, payment information or signed-in response is stored by the
service worker. When a page can't load because the device is offline, the `/offline`
page is shown. A thin banner at the top of every page says when the connection is lost.
Nothing is queued to send later: a submission or payment made offline fails with its
normal error and must be repeated once online.

To roll out a change to caching, edit `public/sw.js` and bump `VERSION`; old caches are
deleted when the new worker activates.

## In-app notification centre

Students get a bell in the header on every page (also in the installed app) with an unread
count, a panel with the latest notifications grouped Today / Yesterday / Earlier, and a full
history at `/dashboard/notifications` with an unread filter, "mark read" and "mark all as read".
On supported installed apps the unread count also shows on the app icon.

Notifications are created on the server (`src/lib/notifications/events.ts`) after each action
commits, in the existing `notifications` collection. Each has a stable event key, so a retry,
repeat or page refresh never creates a duplicate. Events: class scheduled, rescheduled or
cancelled; class reminders (the daily scheduled job, for the next day's classes); new batch
materials; recording submitted, correction requested and approved; announcements; payment
due, overdue, confirmed or failed; registration and batch updates.

Updates are live: the browser listens to the student's own notifications with a short-lived
Firebase sign-in issued by the server. `firestore.rules` lets a user read only their own
notifications and write nothing; "mark as read" goes through the server. If the live
connection isn't available, the bell refreshes every minute and when the app is reopened.

These are in-app notifications, not push notifications: they appear when the student opens
the app. Push is prepared separately (below).

## Push notifications (prepared, not switched on)

`public/sw.js` already shows a push it receives and opens its link (same-site paths only)
when tapped. `src/lib/notifications/push.ts` defines the payload and the topics:
upcoming classes, new learning materials, recording feedback, recording corrections and
academy announcements, and which existing in-app notification types map to them.

Nothing sends pushes yet. To switch them on, the academy needs:
1. VAPID keys (`npx web-push generate-vapid-keys`): `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and a
   server-only `VAPID_PRIVATE_KEY` in the environment. Never commit the private key.
2. A signed-in "Turn on phone notifications" button on `/dashboard/notifications` that calls
   `subscribeToPush()` (`src/lib/pwa/push-client.ts`; it asks the browser's permission only
   when the student clicks) and saves the subscription for that student only, server-side.
   The page already shows the student whether phone notifications are available.
3. A server-side sender called from `recordNotification` in `src/lib/notifications/service.ts`
   for the mapped types, using `buildPushPayload`, and removing subscriptions the push
   service reports as expired. Keep messages short and free of fees, amounts and feedback
   text: lock screens show them.

iOS supports web push only for apps added to the Home Screen (iOS 16.4+).

## Testing

1. `npm run build && npm start`, then open http://localhost:3000.
2. Chrome DevTools → **Application**: **Manifest** shows the name, colours and icons with
   no errors; **Service workers** shows `/sw.js` activated; **Cache storage** holds only
   `swaraanjanam-static-*` with static files.
3. DevTools → **Network** → **Offline**, then reload: the offline page appears, and the
   banner shows on an already-open page.
4. `npm test` checks the manifest, icons, push payload and the caching rules.
