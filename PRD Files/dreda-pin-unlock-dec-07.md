# Claude Code brief: stay signed in on a device, unlock with a 4-digit PIN (7 December 2026)

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`. Keep a copy in `docs/briefs/`.

What this covers: the user signs in with email and password once per device, sets a 4-digit PIN, and from then on opens Dreda with the PIN only. The password is needed again only after signing out, after too many wrong PINs, or if the device's storage is cleared.

## Why the user signs in every time today (found on main, 7 December)

1. **The app signs the user out on purpose.** `src/logic/appEntry/useLogic.ts` checks `isStandalonePwa()` and, when the app is opened from the home screen, calls `signOut()`, clears the signed-in flag and sends the user to `/sign-in`. Its comment says this is deliberate ("a home-screen launch of the installed app never trusts a carried-over session"). `src/shared/config/authSession.ts` repeats the same rule.
2. Nothing else is broken. `getAuth()` in the browser already keeps the Firebase session (refresh token in IndexedDB) and renews the ID token by itself. The session was being saved and then thrown away.

The PIN replaces that forced sign-out as the thing that protects the app on a shared or lost phone.

---

You are working in the Dreda Next.js PWA at `Kraig/app`. House rules: UK English, no em dashes, semantic tokens only, logic in `src/logic` and `src/shared`. Check at 320px, 375px, 768px, 1024px and 1440px.

## 1. Keep the session

1. Remove the forced sign-out from `src/logic/appEntry/useLogic.ts`. A home-screen launch goes to `/loading` like any other launch. Update the comments in `appEntry/useLogic.ts` and `authSession.ts` to the new rule.
2. In `firebaseClient.ts`, create Auth with explicit persistence instead of relying on the default: `initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })`, keeping the lazy singleton and the emulator hook.
3. After sign-in, call `navigator.storage.persist()` (where supported) so the browser is less likely to clear the session and the PIN record.
4. `proxy.ts` stays a redirect helper only. If the signed-in cookie is missing but Firebase still has a user (some browsers clear cookies sooner than IndexedDB), the client re-marks it (`markSignedIn()`) instead of sending the user to sign in.

## 2. The PIN

### 2.1 What it is

- A **device lock**, not a second password. It never leaves the device and is never stored in Firestore. Firestore Security Rules and the Firebase session remain the real security.
- One PIN per user per device, 4 digits.

### 2.2 Storing it

- Store `{ uid, salt, hash, iterations, createdAt, failedAttempts, lockedUntil }` in IndexedDB on the device, keyed by uid. Use `idb-keyval` (small) or the app's existing IndexedDB helper if there is one.
- Hash with the Web Crypto API: PBKDF2, SHA-256, a random 16-byte salt, **Default:** 310,000 iterations. Never store the PIN itself. Compare in constant time.
- Say plainly in the code comments: a 4-digit PIN cannot resist someone who copies the device's storage (10,000 possibilities). Its job is to stop someone who picks up an unlocked phone, which the attempt limits below handle.

### 2.3 Wrong PINs

- After 5 wrong tries: wait 30 seconds, shown as a countdown on the keypad.
- After 10 wrong tries in total: sign out of Firebase, delete the PIN record, and go to `/sign-in` with the message "Too many wrong PINs. Sign in with your password to set a new one."
- A correct PIN resets the count.

### 2.4 When the app locks

- On every fresh launch (cold start).
- When the app returns from the background after **Default:** 5 minutes away (`visibilitychange`). Settings > Security offers Immediately, 1 minute, 5 minutes, 15 minutes.
- Unlocked state lives in memory only, so closing the app always locks it.

## 3. Screens and routing

### 3.1 Flow

```
First time on a device:   /sign-in  ->  /set-pin  ->  /loading  ->  home
Every launch after that:  any route ->  lock screen (same URL)  ->  that route
Forgot PIN:               lock screen -> "Use password instead" -> sign out -> /sign-in -> /set-pin
Sign out:                 signs out, deletes this device's PIN, -> /sign-in
```

### 3.2 Routes and the gate

1. **`/set-pin`**: a new route, shown straight after a successful sign-in (and after sign-up) when this device has no PIN for the user. Two steps: "Create a PIN", then "Enter it again". If the two differ: "The PINs did not match. Try again." Then on to `/loading`. **Default:** setting a PIN is required; there is no skip.
2. **The lock screen is a gate, not a route.** Add `AppLock` to the protected layout, next to the existing `AuthGuard`. In order:
   - no Firebase user: `/sign-in` (as today);
   - user but no PIN on this device: `/set-pin`;
   - locked: render the keypad **instead of** the page (not over it), so no figures show behind it or in the phone's app switcher;
   - unlocked: render the page.
   Because the gate keeps the URL, a notification or a deep link opens on the right screen after the PIN.
3. Add `/set-pin` to `proxy.ts`'s paths for signed-in users. The lock screen needs no proxy change.
4. **Settings > Security**: Change PIN (current PIN, then new PIN twice), Lock after, and Sign out of this device.

### 3.3 The keypad

- The user's first name and avatar at the top, "Enter your PIN", four dots that fill as digits are typed.
- A 3 by 4 grid: 1 to 9, then an empty cell, 0, and Delete. Buttons at least 64px on phone, with a press state, using the v1.0 tokens. On web and tablet the same pad, centred, and the number keys and Backspace work.
- The PIN is checked as soon as the fourth digit is typed. Wrong: the dots shake once (no shake with reduced motion) and clear, with "Wrong PIN. 3 tries left before a short wait." under them.
- "Use password instead" at the bottom.
- `inputmode="numeric"` and `autocomplete="off"`; each key has an accessible label; the dots are announced as "2 of 4 digits entered".
- There is no Figcraft frame for this yet: build it from the Login and settings tokens, and list it as a screen to design.

## 4. Packages

- **Needed:** `idb-keyval` (or nothing, if the app already has an IndexedDB helper). Firebase and the Web Crypto API are already there.
- **Not needed:** no auth library, no server session, no cookies holding tokens. Do not add NextAuth or a custom token store.
- **Later, optional:** Face ID or fingerprint unlock through WebAuthn (`navigator.credentials` with a platform authenticator, used only as a local unlock in place of the PIN). Do not build it in this change.

## 5. Known limits to state in the report

- On iPhone, an app added to the home screen has its own storage, separate from Safari, so the first launch from the home screen needs one sign-in even if the user signed in in Safari.
- Safari may clear a site's storage after several weeks without use; then the user signs in once and sets the PIN again. `navigator.storage.persist()` reduces this on Android and desktop.

## 6. Tests

1. PIN hashing: the same PIN and salt give the same hash; a different PIN does not match; the PIN is never written in clear.
2. Attempts: 5 wrong gives the 30-second wait; 10 wrong signs out and deletes the record; a correct PIN resets the count.
3. Gate order: no user goes to sign in; user with no PIN goes to `/set-pin`; locked shows the keypad and does not render the page; unlocked renders the page.
4. Relaunch: closing and reopening the installed app (or a reload in the browser) shows the keypad, not `/sign-in`.
5. Returning after more than the lock time locks; returning sooner does not.
6. Sign out deletes the device's PIN; signing in as another user on the same device asks that user to set their own.

Then by hand on a phone: install the app to the home screen, sign in, set a PIN, close it fully, reopen: the keypad shows and the PIN opens it. Leave it in the background for 6 minutes: it locks.

## Report back

Files changed; anything else that signed the user out or cleared the session; the IndexedDB store used; results of the tests and the phone check.

## Defaults for the owner to confirm

1. Setting a PIN is required after signing in on a device; there is no skip.
2. The app locks on every launch and after 5 minutes in the background; the time is changeable in Settings.
3. 5 wrong PINs give a 30-second wait; 10 sign the user out.
4. Signing out deletes the PIN on that device.
5. Face ID and fingerprint unlock come later, not in this change.
