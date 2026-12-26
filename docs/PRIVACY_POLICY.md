# TrainWatch Privacy Policy

**Effective date:** 25 December 2026

**Operator:** Jashwanth J, India

**Privacy contact:** [26jashwanth@gmail.com](mailto:26jashwanth@gmail.com)

TrainWatch is a free Android app for finding Indian rail journey options and monitoring available seats. This policy describes the data used by the current app. It should be reviewed by a qualified lawyer before being treated as final legal advice or a complete regulatory notice.

## Information used by TrainWatch

- **Journey searches:** Origin, destination, travel date, class, quota, and selected train are sent to TrainWatch's service and train-data providers to return schedules, availability, fares, and route suggestions.
- **Seat alerts:** When you create an alert, the service stores the train and journey details, alert threshold and status, and an anonymous Firebase user identifier. The app also registers a device identifier and Firebase Cloud Messaging push token so an alert can reach your phone.
- **Booking opening reminders:** A train name or number typed into the search is forwarded by TrainWatch's backend to an independent train-suggestion service; the query is not sent with your Firebase user ID or push token. If you save a reminder, TrainWatch stores the selected train, stations, date, class, expected opening time, status and anonymous account ID. The reminder uses the same registered push device to send opening alerts.
- **App activity:** Microsoft Clarity is integrated to understand screen usage and app interactions. The app sends screen names, selected event names, an anonymous app identifier, and app-version/platform information. Depending on the Clarity SDK's operation, session recordings and technical device or network data may also be processed. Do not enter payment information or personal identifiers into app feedback.
- **Service operation:** Google/Firebase and hosting infrastructure may process technical request and diagnostic data needed to authenticate requests, prevent abuse, deliver notifications, and operate the service.

TrainWatch does not currently display ads or sell user data. The app does not require a named account or Google sign-in for the current Android flow. It does not take payments or issue railway tickets.

## Why this data is used

The data above is used to answer journey searches, produce route suggestions, keep and deliver seat alerts, secure app requests, diagnose failures, and understand which app screens need improvement.

## Services involved

TrainWatch uses Google Firebase Authentication, App Check, Cloud Messaging, and Firestore; Google Cloud hosting; Microsoft Clarity; and independent railway-data services needed to answer a search. Station search terms go to a station-suggestion service. Journey stations, date, class, quota, and selected train may go to train-search and seat-availability services. Train numbers go to a schedule service for stops and timings, which TrainWatch may cache. Train-name or number search terms go to a train-suggestion service for booking opening reminders. These services may process requests under their own privacy terms and outside India. TrainWatch does not intentionally send your Firebase user ID or push token to railway-data services. Their use does not imply affiliation or endorsement.

## Retention and your choices

You can remove a seat alert or booking opening reminder in the app. TrainWatch 2.7.0 and later also lets you delete the current anonymous account and associated TrainWatch alerts and device registrations from the home screen menu. Account deletion also removes any saved booking opening reminders. See the [data deletion page](https://trainwatch.jashh.me/delete-data/) or contact [26jashwanth@gmail.com](mailto:26jashwanth@gmail.com) if you no longer have access. Contact us before clearing app data if possible so the old session can be identified. Some diagnostic and provider records may remain for operational or legal reasons.

A precise retention schedule for each backend and analytics record has **not yet been confirmed**. The operator must confirm and publish one before relying on this policy as a complete final notice. Requests will be handled in accordance with applicable law.

You may deny Android notification permission; searches will still work, but push alerts will not reach that device. Network-level blocking of Clarity may prevent analytics without affecting the search experience.

## Security

TrainWatch uses authenticated backend requests and Firebase App Check on protected routes. No internet service can promise absolute security. Report a suspected issue through the [private security channel](../SECURITY.md).

## Changes and contact

Changes to this policy will be published at this URL with an updated date. For privacy questions or requests, email [26jashwanth@gmail.com](mailto:26jashwanth@gmail.com).
