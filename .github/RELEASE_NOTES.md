What's New in TrainWatch v2.6.0

- Secure Smart Routes and Seat Alerts: Requests now use Firebase App Check and an anonymous Firebase session. Google sign-in is not required.
- Backend Access Restored: Fixed the Cloud Run 403 that prevented the app from reaching Smart Routes and Seat Alerts.
- Reliable Alert Checks: The five-minute Cloud Scheduler job continues to check alerts and send qualifying notifications.
- Existing Alerts: Alerts created by older app versions continue until they expire. Recreate them in this version to manage them in the app.
