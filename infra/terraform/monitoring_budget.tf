# Cloud Monitoring Alerts and GCP Billing Budget

# Notification channel for operational alerts
resource "google_monitoring_notification_channel" "email" {
  display_name = "TrainWatch Staging Operational Alerts"
  type         = "email"

  labels = {
    email_address = var.alert_notification_email
  }
}

# Alert on Cloud Run 5xx server errors (> 5% error rate)
resource "google_monitoring_alert_policy" "cloud_run_errors" {
  display_name = "TrainWatch Cloud Run 5xx Error Rate High"
  combiner     = "OR"

  conditions {
    display_name = "Cloud Run 5xx response count > 5"

    condition_threshold {
      filter          = "resource.type = \"cloud_run_revision\" AND metric.type = \"run.googleapis.com/request_count\" AND metric.labels.response_code_class = \"5xx\""
      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 5

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_RATE"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.name]

  alert_strategy {
    auto_close = "1800s"
  }
}

# Count only exceptional delivery transitions. Routine checks and successful
# sends do not generate Firestore audit rows or monitoring metric points.
resource "google_logging_metric" "notification_pipeline_errors" {
  name   = "trainwatch-notification-errors-${var.environment}"
  filter = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${google_cloud_run_v2_service.api.name}\" AND (textPayload:\"reminder_query_failed\" OR textPayload:\"reminder_check_failed\" OR textPayload:\"fcm_send_failed\" OR textPayload:\"fcm_rejected\" OR textPayload:\"no_registered_device\")"
}

resource "google_monitoring_alert_policy" "notification_pipeline_errors" {
  display_name = "TrainWatch notification delivery needs attention (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "A reminder check or notification delivery failed"

    condition_threshold {
      filter          = "resource.type = \"cloud_run_revision\" AND metric.type = \"logging.googleapis.com/user/${google_logging_metric.notification_pipeline_errors.name}\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = 0

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.name]

  alert_strategy {
    auto_close = "1800s"
  }
}

# Cloud Billing Budget with threshold notifications (optional, requires billing_account_id)
resource "google_billing_budget" "staging_budget" {
  count = var.billing_account_id != "" ? 1 : 0

  billing_account = var.billing_account_id
  display_name    = "TrainWatch Staging Monthly Budget Cap"

  budget_filter {
    projects = ["projects/${var.project_id}"]
  }

  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(var.budget_amount_monthly_usd)
    }
  }

  threshold_rules {
    threshold_percent = 0.50
    spend_basis       = "CURRENT_SPEND"
  }

  threshold_rules {
    threshold_percent = 0.80
    spend_basis       = "CURRENT_SPEND"
  }

  threshold_rules {
    threshold_percent = 1.00
    spend_basis       = "CURRENT_SPEND"
  }

  all_updates_rule {
    monitoring_notification_channels = [google_monitoring_notification_channel.email.name]
    disable_default_iam_recipients   = false
  }
}
