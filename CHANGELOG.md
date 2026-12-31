# Changelog

Notable changes to the public Android app are summarized here. Download current and previous APKs from [GitHub Releases](https://github.com/jashwanth-cse/TrainWatch/releases).

## v3.0.1 — pending release

- Booking opening notifications show the train name, journey date and observed availability or booking status for the selected class.
- Shorten the Smart Split cache notice to “Results are cached for 5 minutes.”

## v3.0.0 — pending release

- Show the train, route and last checked availability in seat alert notifications, with the check time so delayed alerts are clear.
- Reduce repeated network checks and screen updates to improve responsiveness and battery use on slower devices.

## v2.12.0 — pending release

- Monitor booking status daily for trains whose standard opening period is not verified; retry failed checks every five minutes on the estimated opening day.
- Alert only when booking status is observed, and clarify the 8:00 AM estimate in the app.
- Correct the bottom dock safe-area spacing and refine the TrainWatch header on smaller phones.

## v2.11.1 — pending release

- Clarify the in-app description of independent railway-data services.

## v2.11.0 — pending release

- Replace the TrainWatch app icon with the final supplied artwork throughout the app, launcher, splash, and website favicon.
- Keep the full-color logo on Android launchers with a white background.
- Include the new seat booking opening notifier and the three-tab navigation from the previous preview.

## v2.10.0 — unreleased preview

- Find Track Seat, Multi Split and Booking Alerts together in the bottom navigation; swipe between them.
- Refined screen spacing and the side menu interaction.
- Android APK now includes both 32-bit and 64-bit ARM support.

## v2.9.0 — 2026-12-26

- Add advance booking opening reminders for supported trains and classes.
- Search trains by name or number, preview the expected opening, and manage saved reminders.
- Receive an opening alert and, when status becomes visible later, an update. Always confirm current status on IRCTC.

## v2.8.0 — 2026-12-25

- Made the TrainWatch branding more compact on both home tabs so it does not overlap the headline.
- Kept the side menu below the Android status bar and refined its spacing.
- Replaced the train results date panel's Change label with a compact arrow.

## v2.7.0 — 2026-12-25

- View a train's scheduled stops and times, with your selected part of the route highlighted.
- Delete your anonymous account, saved alerts and registered devices from the app.
- Enjoy a refreshed app icon and opening, clearer Smart Split labels, and friendlier retry messages.

## v2.6.4 — 2026-12-23

- Show a clear offline or retry state when seat alerts cannot be loaded, instead of incorrectly saying no alerts are configured.
- Keep the last loaded alerts visible with a stale-data notice if a refresh fails.

## v2.6.3 — 2026-12-10

- Replaced the default Expo launch symbol with the TrainWatch splash artwork on Android.

## v2.6.2 — 2026-12-02

- Improved push-token registration after an app update and on return to the foreground.
- Kept newly triggered alerts pending briefly while a device registers for notifications.
- Deactivated push tokens rejected as unregistered by Firebase.

## v2.6.1

- Improved Microsoft Clarity startup event handling and diagnostics.

## v2.6.0

- Added Firebase anonymous identity and App Check to protected app requests.

For the exact changes and APK for each version, see its GitHub release.
