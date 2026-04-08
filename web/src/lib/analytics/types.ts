"use client";

export type AnalyticsEventName =
  | "cta_click"
  | "sign_up_start"
  | "sign_up_complete"
  | "login_start"
  | "login_complete"
  | "auth_failure"
  | "email_verification_view"
  | "email_verification_resend"
  | "email_verification_success"
  | "email_verification_blocked"
  | "checkout_start"
  | "checkout_success"
  | "checkout_cancel"
  | "billing_portal_open"
  | "dashboard_list_view"
  | "dashboard_create"
  | "dashboard_open"
  | "dashboard_rename"
  | "dashboard_delete"
  | "settings_open"
  | "prompt_bar_open"
  | "prompt_submit"
  | "prompt_clarification_requested"
  | "prompt_clarification_submit"
  | "widget_create"
  | "widget_edit"
  | "widget_delete"
  | "widget_template_save"
  | "widget_template_insert"
  | "widget_autofix"
  | "text_annotation_create"
  | "text_annotation_edit"
  | "text_annotation_layout_change"
  | "canvas_tool_change"
  | "canvas_drawing_clear"
  | "saved_widgets_open"
  | "workspace_engaged"
  | "logout";

export type AnalyticsUserPropertyName =
  | "auth_provider"
  | "email_verified"
  | "subscription_status"
  | "has_used_trial";

export type AnalyticsParamName =
  | "app_env"
  | "attachment_count"
  | "auth_flow"
  | "auth_method"
  | "checkout_origin"
  | "cta_name"
  | "dashboard_count"
  | "dashboard_count_bucket"
  | "delete_surface"
  | "destination"
  | "editing_mode"
  | "engagement_type"
  | "error_type"
  | "has_attachments"
  | "logged_in"
  | "page_location"
  | "page_path"
  | "page_title"
  | "page_type"
  | "plan_key"
  | "plan_tier"
  | "previous_tool_name"
  | "result_status"
  | "saved_widget_count"
  | "selected_context"
  | "source_surface"
  | "stroke_count"
  | "subscription_status"
  | "tool_name"
  | "was_already_saved"
  | "widget_count_bucket"
  | "widget_type"
  | "layout_action";

export type AnalyticsPrimitive = string | number | boolean;

export type AnalyticsEventParams = Partial<
  Record<AnalyticsParamName, AnalyticsPrimitive | null | undefined>
>;

export type AnalyticsUserProperties = Partial<
  Record<AnalyticsUserPropertyName, AnalyticsPrimitive | null | undefined>
>;

export type PageType =
  | "landing"
  | "login"
  | "register"
  | "verify_email"
  | "dashboards_index"
  | "dashboard_workspace"
  | "dashboard_settings";
