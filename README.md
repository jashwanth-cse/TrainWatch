<div align="center">

<img src="mobile/assets/icon.png" alt="TrainWatch logo" width="160">

# TrainWatch

### More options when your direct train ticket is waitlisted

Find possible same-train journeys, compare the fare and seat status, and track availability from your Android phone.

[**Download the latest APK**](https://github.com/jashwanth-cse/TrainWatch/releases/latest) · [Website](https://jashwanth-cse.github.io/TrainWatch/) · [See the app](#see-trainwatch-in-action) · [User guide](docs/USER_GUIDE.md)

<a href="https://github.com/jashwanth-cse/TrainWatch/releases"><img src="https://img.shields.io/github/downloads/jashwanth-cse/TrainWatch/total?label=Release%20downloads&amp;color=0875e8&amp;labelColor=102447&amp;style=for-the-badge" alt="Total GitHub release asset downloads" height="38"></a>

<sub>Updated from GitHub Releases. Downloads are not a count of unique or active users.</sub>

</div>

## The journey does not have to end at “waitlisted”

A direct ticket can show a waitlist even when seats are available for separate parts of the journey. TrainWatch helps Indian rail travelers check those possibilities on the **same train**, see the fare and seat-change trade-off, and understand what to book. You can also watch available seats on a selected service and receive an alert when your chosen condition is met.

TrainWatch shows options based on availability returned at search time. Seats, fares, quotas, and booking rules can change. **Always verify the final details in IRCTC before paying.**

## See TrainWatch in action

> **Demo video coming soon.** A 10–20 second walkthrough will show a direct RAC or waitlisted result, a same-train alternative, and the booking steps. The real app screens below show that flow today.

<div align="center">

<a href="assets/screenshots/smart-split.jpg"><img src="assets/screenshots/smart-split.jpg" alt="Smart Split Discovery compares a RAC direct ticket with two available legs on the same train" width="320"></a>

<br>

<em>Example: compare a direct RAC ticket with two available segments on the same train. Tap for the full-size screen.</em>

</div>

## What you can do

- **Search a journey in one place.** Enter stations, date, class, and quota to see matching trains. [View search](assets/screenshots/search.jpg).
- **Check the current seat picture.** See available, RAC, or waitlisted status where the provider returns it, alongside fares and journey details.
- **Look beyond the direct ticket.** Smart Split Discovery compares a direct result with possible consecutive segments on the same train. [View comparison](assets/screenshots/smart-split.jpg).
- **Explore another quota or boarding option.** When available, TrainWatch can show an origin-quota alternative and explain the boarding point to select. An RAC alternative remains RAC. [View example](assets/screenshots/origin-quota.jpg).
- **Understand the booking steps.** Results name each segment and explain how to complete the booking on IRCTC. TrainWatch does not sell or issue tickets. [View guide](assets/screenshots/booking-guide.jpg).
- **Track available seats.** Set an alert for a selected train, class, and date when available seats drop below your threshold. Pause, edit, check, or delete it in the app. [View alert setup](assets/screenshots/seat-alert-setup.jpg).
- **Keep the app current.** TrainWatch checks GitHub Releases for a newer APK and offers an in-app update path.

## How it works

1. **Search.** Choose your route, date, class, and quota.
2. **Compare.** Open a train to inspect its direct status and any suggested same-train alternative, including the fare and booking instructions.
3. **Decide and track.** Verify the option in IRCTC before booking. If you want to watch available seats, set an alert and allow notifications.

## Get started on Android

1. Open the [latest TrainWatch release](https://github.com/jashwanth-cse/TrainWatch/releases/latest) on your Android phone and download the `.apk` under **Assets**.
2. Open the downloaded file. If Android asks, allow your browser or file manager to **install unknown apps** for this installation.
3. Open TrainWatch. An anonymous app session starts automatically; no Google sign-in is needed.
4. Search a journey. Allow notifications only if you want seat alerts.

The published APK targets **64-bit ARM Android devices**. It needs an internet connection for search, current availability, smart routes, and alert sync. Expo SDK 58 supports Android 7 and newer; this release has been verified on Android 16, while compatibility on older devices may vary. There is no public iOS release or Play Store listing. Install updates over the existing app to retain local app data.

## Pricing

TrainWatch is **free to use**. There are no paid plans, trials, or ads in the current app.

## Screenshots

Click any screen to see its original resolution.

| Search and compare | Booking guidance | Seat alerts |
| :---: | :---: | :---: |
| [<img src="assets/screenshots/search.jpg" alt="Search by route, date, class and quota" width="225">](assets/screenshots/search.jpg) | [<img src="assets/screenshots/smart-split.jpg" alt="Compare direct and same-train split options" width="225">](assets/screenshots/smart-split.jpg) | [<img src="assets/screenshots/seat-alert-setup.jpg" alt="Choose an available-seat alert threshold" width="225">](assets/screenshots/seat-alert-setup.jpg) |
| Choose your journey | Compare direct and split options | Set an availability threshold |
| [<img src="assets/screenshots/origin-quota.jpg" alt="Origin quota alternative" width="225">](assets/screenshots/origin-quota.jpg) | [<img src="assets/screenshots/booking-guide.jpg" alt="IRCTC booking instructions" width="225">](assets/screenshots/booking-guide.jpg) | [<img src="assets/screenshots/my-seat-alerts.jpg" alt="Manage an active seat alert" width="225">](assets/screenshots/my-seat-alerts.jpg) |
| Explore another quota option | Follow the booking instructions | Manage an active alert |

## Roadmap and feedback

**Shipped:** Android APK, train search, current availability, same-train Smart Split Discovery, booking guidance, available-seat alerts, and in-app update checks.

**In progress:** No public feature commitment has been announced.

**Planned:** Requests are being collected before a dated roadmap is published. Tell us what would make TrainWatch more useful through a [feature request](https://github.com/jashwanth-cse/TrainWatch/issues/new/choose).

## Support

- **Bug or app problem:** [Open a bug report](https://github.com/jashwanth-cse/TrainWatch/issues/new/choose). Please omit PNRs, phone numbers, tokens, and other private data.
- **Feature idea:** [Open a feature request](https://github.com/jashwanth-cse/TrainWatch/issues/new/choose).
- **How to use the app:** [User guide](docs/USER_GUIDE.md).
- **Private security report:** [Security policy](SECURITY.md).
- **Email:** [26jashwanth@gmail.com](mailto:26jashwanth@gmail.com).

GitHub Discussions is not enabled yet. Issues and email are the current feedback channels.

## Questions people ask

<details><summary>Does TrainWatch book or guarantee a seat?</summary>

No. It discovers and explains possible options. Availability can change before you book, and an RAC result is not a confirmed berth. Complete and verify every booking through IRCTC.

</details>

<details><summary>Do I need an account?</summary>

The app starts an anonymous Firebase session so alerts can be associated with your installation. Google sign-in is not required in the current Android flow.

</details>

<details><summary>What data does the app use?</summary>

Journey searches go to train-data services. Seat alerts use an anonymous user ID, journey and alert details, and a device push token. Microsoft Clarity is integrated for app analytics. Read the [Privacy Policy](docs/PRIVACY_POLICY.md) for details.

</details>

<details><summary>How are app requests protected?</summary>

Protected backend routes check Firebase identity and Firebase App Check tokens. These checks reduce unauthorized access; they do not make an installed app tamper-proof. See [security reporting](SECURITY.md) if you find a vulnerability.

</details>

<details><summary>Does it work offline?</summary>

No. Search, current availability, smart-route discovery, and alert updates need a network connection. Previously viewed data can become stale.

</details>

<details><summary>Can I use or redistribute the source code?</summary>

This is a **source-available showcase repository**, not an open-source project. The TrainWatch code and app are proprietary. See the [license](LICENSE) for permitted use of the official APK and source restrictions.

</details>

## License and legal

**Proprietary software. All rights reserved.** See the [TrainWatch license](LICENSE), [Terms of Service](docs/TERMS_OF_SERVICE.md), and [Privacy Policy](docs/PRIVACY_POLICY.md). Third-party components remain under their own licenses. TrainWatch is an independent planning tool and is not an official IRCTC or Indian Railways app.

---

<div align="center">

[Website](https://jashwanth-cse.github.io/TrainWatch/) · [Download the latest APK](https://github.com/jashwanth-cse/TrainWatch/releases/latest) · [User guide](docs/USER_GUIDE.md) · [Contact](mailto:26jashwanth@gmail.com)

Built by Jashwanth J.

</div>
