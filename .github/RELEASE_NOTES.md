What's New in TrainWatch v2.6.2

- Seat Alerts: Push token registration now retries after sign-in and when the app returns to the foreground, so an in-place update can recover from a temporary registration failure.
- Alert Delivery: The backend waits briefly for a device token instead of discarding an alert before a phone registers. Invalid FCM tokens are deactivated when Firebase rejects them.
- Microsoft Clarity: Clarity works when your network allows its service domains. If you use an ad-blocking DNS service, allow `www.clarity.ms`, `r.clarity.ms`, and `apps.report.clarity.ms` to see analytics.
