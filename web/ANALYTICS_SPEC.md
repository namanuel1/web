# Analytics Spec

## Goal

Implement a GA4-based analytics framework that is:

- robust enough for product, funnel, and retention analysis
- simple enough to query in GA4 without rebuilding the schema every week
- safe from noisy, high-cardinality payloads that make reporting unusable

This app is a Next.js web app with these main journeys:

- anonymous landing -> pricing CTA -> register/login
- verify email for password users
- dashboards index -> create/open/manage dashboard
- dashboard workspace -> submit prompts -> create/edit widgets
- checkout and subscription management

## Principles

- Track business actions, not every click.
- Use manual pageviews for SPA navigation.
- Keep event names stable and event parameters low-cardinality.
- Never send prompt text, email address, dashboard name, widget code, or other user content to GA4.
- Use GA4 for fast reporting and funnels; use BigQuery for retention cohorts and deeper analysis.

## GA4 Setup

### Properties and streams

- Create one GA4 property for production.
- Create one GA4 property or separate web stream for non-production.
- Enable BigQuery export on production from day 1.
- Enable DebugView for QA.
- Set GA4 data retention to 14 months.
- Add internal traffic filters for your own team.

### Google tag setup

- Add the Google tag once in the root layout.
- Set `send_page_view: false`.
- Send `page_view` manually on route changes.
- Only set `user_id` when the user is authenticated.

Reason: this is a client-routed app, so manual pageviews avoid double-counting and make route instrumentation predictable.

## Implementation Shape

Add these files:

- `web/src/lib/analytics/types.ts`
- `web/src/lib/analytics/client.ts`
- `web/src/lib/analytics/events.ts`
- `web/src/app/components/AnalyticsProvider.tsx`

Wire them here:

- `web/src/app/layout.tsx`
- `web/src/app/components/AuthProvider.tsx`

### Environment variables

- `NEXT_PUBLIC_GA_MEASUREMENT_ID`
- `NEXT_PUBLIC_APP_ENV` with values like `development`, `staging`, `production`

### Client API

```ts
type AnalyticsEventName =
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

type EventParams = Record<string, string | number | boolean | null | undefined>;

declare function trackPageView(params: {
  page_type: string;
  page_path: string;
  page_location: string;
  page_title?: string;
  logged_in: boolean;
  app_env: string;
}): void;

declare function trackEvent(name: AnalyticsEventName, params?: EventParams): void;
declare function identifyUser(userId: string, props?: EventParams): void;
declare function clearUser(): void;
```

## Common Event Parameters

Attach these when relevant:

- `page_type`: `landing`, `login`, `register`, `verify_email`, `dashboards_index`, `dashboard_workspace`, `dashboard_settings`
- `source_surface`: UI surface where the event originated
- `logged_in`: boolean
- `auth_method`: `password`, `google`
- `plan_key`: `standard_monthly`, `standard_yearly`
- `plan_tier`: `monthly`, `yearly`
- `result_status`: `success`, `failure`
- `widget_type`: `react`, `html`, `text`
- `has_attachments`: boolean
- `attachment_count`: number
- `selected_context`: boolean
- `dashboard_count_bucket`: `0`, `1`, `2_5`, `6_plus`
- `widget_count_bucket`: `0`, `1`, `2_5`, `6_10`, `11_plus`
- `tool_name`: `select`, `pen`
- `destination`: route or section id
- `checkout_origin`: `pricing_landing`, `settings`, `post_auth`
- `app_env`: `development`, `staging`, `production`

Do not send these to GA4:

- `prompt`
- `dashboard_id`
- `widget_id`
- `dashboard_name`
- `user_email`
- any file contents or attachment text

## User Identity and User Properties

Set `user_id` to Firebase `uid` inside `AuthProvider`.

Recommended user properties:

- `auth_provider`: `password`, `google`, `unknown`
- `email_verified`: boolean
- `subscription_status`: `none`, `trialing`, `active`, `past_due`, `canceled`
- `has_used_trial`: boolean

Rules:

- set user properties after auth state changes
- clear `user_id` and user properties on logout
- do not use email as identity

## Pageview Spec

### Fire rule

Send one `page_view` on:

- first client render
- every pathname/search-param change

### Route mapping

- `/` -> `landing`
- `/login` -> `login`
- `/register` -> `register`
- `/verify-email` -> `verify_email`
- `/dashboards` -> `dashboards_index`
- `/dashboards/[id]` -> `dashboard_workspace`
- `/dashboards/settings` -> `dashboard_settings`

### Extra pageview parameters

- `logged_in`
- `page_type`
- `app_env`

## Event Catalog

### Marketing and CTA events

| Event | Fire rule | Key parameters | Source |
| --- | --- | --- | --- |
| `cta_click` | User clicks a meaningful CTA or nav conversion link | `cta_name`, `source_surface`, `destination`, `plan_key?`, `plan_tier?` | `Navbar.tsx`, `Hero.tsx`, `Plans.tsx`, settings billing |

Use `cta_click` for:

- landing navbar `Sign in`
- landing navbar `Get started`
- hero `Get Started`
- hero `See how it works`
- pricing plan CTA buttons
- settings subscription buttons

Recommended `cta_name` values:

- `navbar_sign_in`
- `navbar_get_started`
- `hero_get_started`
- `hero_see_how_it_works`
- `pricing_start_trial`
- `settings_subscribe`
- `settings_manage_billing`

### Auth events

| Event | Fire rule | Key parameters | Source |
| --- | --- | --- | --- |
| `sign_up_start` | Password register form submitted or Google register clicked | `auth_method`, `plan_key?`, `source_surface` | `register/page.tsx` |
| `sign_up_complete` | Register succeeds | `auth_method`, `plan_key?` | `register/page.tsx`, `AuthProvider.tsx` for Google path |
| `login_start` | Password login submitted or Google login clicked | `auth_method`, `plan_key?`, `source_surface` | `login/page.tsx` |
| `login_complete` | Login succeeds | `auth_method`, `plan_key?` | `login/page.tsx`, `AuthProvider.tsx` for Google path |
| `auth_failure` | Login/register attempt fails | `auth_flow`, `auth_method`, `error_type` | `login/page.tsx`, `register/page.tsx` |
| `email_verification_view` | Verify-email page is shown | `source_surface` | `verify-email/page.tsx` |
| `email_verification_resend` | Resend button succeeds | none | `verify-email/page.tsx` |
| `email_verification_success` | User continues after verification and passes check | none | `verify-email/page.tsx` |
| `email_verification_blocked` | User clicks continue but is still unverified | none | `verify-email/page.tsx`, `AuthProvider.tsx` |

Notes:

- For Google auth, fire completion only once the auth call resolves and the user exists.
- If a `plan` query param exists, include it in auth events.

### Checkout and billing events

| Event | Fire rule | Key parameters | Source |
| --- | --- | --- | --- |
| `checkout_start` | Checkout request starts before redirect to Stripe | `plan_key`, `plan_tier`, `checkout_origin` | `Plans.tsx`, `login/page.tsx`, `register/page.tsx`, `dashboards/settings/page.tsx` |
| `checkout_success` | User lands on `/dashboards?checkout=success` | `checkout_origin` if known | `dashboards/page.tsx` |
| `checkout_cancel` | User lands on `/?checkout=cancelled` | `checkout_origin` if known | landing page route watcher |
| `billing_portal_open` | Billing portal session request succeeds | `subscription_status` | `dashboards/settings/page.tsx` |

Rules:

- Dedupe `checkout_success` and `checkout_cancel` with `sessionStorage` so refresh does not replay them.
- Fire `checkout_start` before `window.location.href = url`.

### Dashboard list events

| Event | Fire rule | Key parameters | Source |
| --- | --- | --- | --- |
| `dashboard_list_view` | Dashboards list finishes loading | `dashboard_count`, `dashboard_count_bucket` | `dashboards/page.tsx` |
| `dashboard_create` | Create dashboard API call succeeds | `source_surface` | `dashboards/page.tsx` |
| `dashboard_open` | User opens a dashboard from list or after migration redirect | `source_surface`, `widget_count_bucket?` | `dashboards/page.tsx`, `dashboards/[id]/page.tsx` |
| `dashboard_rename` | Rename succeeds | none | `dashboards/page.tsx` |
| `dashboard_delete` | Delete succeeds | `widget_count_bucket?` | `dashboards/page.tsx` |
| `settings_open` | User navigates to settings | `source_surface` | `dashboards/page.tsx` |

Recommended `source_surface` values:

- `dashboard_header_create`
- `dashboard_empty_state_create`
- `dashboard_card`
- `dashboard_card_menu`
- `dashboard_header_settings`

### Workspace interaction events

| Event | Fire rule | Key parameters | Source |
| --- | --- | --- | --- |
| `prompt_bar_open` | Command bar opens from pill click or keyboard shortcut | `source_surface`, `selected_context` | `PromptBar.tsx` |
| `prompt_submit` | User submits prompt | `has_attachments`, `attachment_count`, `selected_context`, `editing_mode` | `Dashboard.tsx`, `PromptBar.tsx` |
| `prompt_clarification_requested` | AI asks a clarification question | `selected_context`, `editing_mode` | `Dashboard.tsx` |
| `prompt_clarification_submit` | User answers clarification prompt | `has_attachments`, `attachment_count` | `Dashboard.tsx` |
| `widget_create` | AI result creates a new widget | `widget_type`, `has_attachments` | `Dashboard.tsx` |
| `widget_edit` | AI result edits an existing widget | `widget_type` | `Dashboard.tsx` |
| `widget_delete` | User deletes widget | `widget_type`, `delete_surface` | `Dashboard.tsx`, `Widget.tsx` |
| `widget_template_save` | Save widget for later succeeds | `widget_type`, `was_already_saved` | `Dashboard.tsx` |
| `widget_template_insert` | User inserts saved widget into dashboard | `widget_type` | `Dashboard.tsx` |
| `widget_autofix` | Runtime auto-fix completes with replacement code | `widget_type`, `result_status` | `Dashboard.tsx` |
| `text_annotation_create` | Text annotation created | none | `Dashboard.tsx` |
| `text_annotation_edit` | Text annotation AI edit succeeds | none | `Dashboard.tsx` |
| `text_annotation_layout_change` | Text annotation layout command succeeds | `layout_action` | `Dashboard.tsx` |
| `saved_widgets_open` | Saved widgets modal opens | `saved_widget_count` | `Dashboard.tsx` |
| `canvas_tool_change` | User changes tool between `select` and `pen` | `tool_name`, `previous_tool_name` | `Dashboard.tsx` |
| `canvas_drawing_clear` | User clears drawn strokes | `stroke_count` | `Dashboard.tsx` |
| `workspace_engaged` | First meaningful product action in a session/day | `engagement_type` | shared helper |

Rules:

- Fire `prompt_submit` at the beginning of `submit()`.
- Fire `widget_create` only when the result branch adds a new widget.
- Fire `widget_edit` only when the result branch updates an existing widget.
- Do not fire events for drag, pan, resize, zoom, or every pen stroke. That noise will damage analysis.
- `workspace_engaged` should fire once per browser session and once per calendar day per authenticated user. Use `sessionStorage` for session dedupe and derive daily retention in BigQuery.

Recommended `engagement_type` values:

- `dashboard_create`
- `prompt_submit`
- `widget_create`
- `widget_edit`
- `template_insert`
- `text_annotation_create`

### Account events

| Event | Fire rule | Key parameters | Source |
| --- | --- | --- | --- |
| `logout` | User intentionally signs out | `source_surface` | `dashboards/settings/page.tsx`, `verify-email/page.tsx` |

## Exact File Mapping

### Root

- `web/src/app/layout.tsx`
  - load Google tag
  - mount `AnalyticsProvider`

- `web/src/app/components/AuthProvider.tsx`
  - call `identifyUser(uid, props)` on sign-in
  - call `clearUser()` on sign-out
  - fire `email_verification_blocked` when password users are redirected back to verify flow

### Landing

- `web/src/components/landing/Navbar.tsx`
  - fire `cta_click` for nav links that matter to acquisition

- `web/src/components/landing/Hero.tsx`
  - fire `cta_click` for primary and secondary hero CTA

- `web/src/components/pricing/Plans.tsx`
  - fire `cta_click` on plan button click
  - fire `checkout_start` after auth checks pass and before Stripe redirect

### Auth

- `web/src/app/login/page.tsx`
  - `login_start`, `login_complete`, `auth_failure`
  - if `plan` exists, include `plan_key`
  - if post-auth sends user into checkout, include `checkout_origin=post_auth`

- `web/src/app/register/page.tsx`
  - `sign_up_start`, `sign_up_complete`, `auth_failure`
  - Google path may go directly to dashboard or checkout

- `web/src/app/verify-email/page.tsx`
  - `email_verification_view`
  - `email_verification_resend`
  - `email_verification_success`
  - `logout`

### Dashboards index

- `web/src/app/dashboards/page.tsx`
  - `dashboard_list_view`
  - `dashboard_create`
  - `dashboard_open`
  - `dashboard_rename`
  - `dashboard_delete`
  - `settings_open`
  - `checkout_success`

### Workspace

- `web/src/app/dashboards/[id]/page.tsx`
  - pageview only
  - optional `dashboard_open` if you want open measured on actual workspace load instead of list click

- `web/src/app/components/PromptBar.tsx`
  - `prompt_bar_open`

- `web/src/app/components/Dashboard.tsx`
  - `prompt_submit`
  - `prompt_clarification_requested`
  - `prompt_clarification_submit`
  - `widget_create`
  - `widget_edit`
  - `widget_delete`
  - `widget_template_save`
  - `widget_template_insert`
  - `widget_autofix`
  - `text_annotation_create`
  - `text_annotation_edit`
  - `text_annotation_layout_change`
  - `saved_widgets_open`
  - `canvas_tool_change`
  - `canvas_drawing_clear`
  - `workspace_engaged`

### Settings and billing

- `web/src/app/dashboards/settings/page.tsx`
  - `settings_open` via pageview and optionally explicit event
  - `cta_click` for subscribe/manage billing
  - `checkout_start`
  - `billing_portal_open`
  - `logout`

## GA4 Custom Dimensions

Register these event-scoped custom dimensions:

- `page_type`
- `source_surface`
- `auth_method`
- `plan_key`
- `plan_tier`
- `checkout_origin`
- `widget_type`
- `has_attachments`
- `attachment_count`
- `selected_context`
- `editing_mode`
- `result_status`
- `tool_name`
- `previous_tool_name`
- `engagement_type`
- `dashboard_count_bucket`
- `widget_count_bucket`
- `layout_action`

Register these user-scoped custom dimensions if needed:

- `auth_provider`
- `email_verified`
- `subscription_status`
- `has_used_trial`

## GA4 Key Events

Mark these as key events:

- `sign_up_complete`
- `login_complete`
- `dashboard_create`
- `prompt_submit`
- `workspace_engaged`
- `checkout_start`
- `checkout_success`

## Retention and Activation Definitions

### Activation

A user is activated when both are true within 24 hours of signup:

- they create a dashboard
- they submit at least one prompt

Secondary activation slice:

- users who also get a `widget_create` in the same day

### Retained user

A retained user is an authenticated user who triggers `workspace_engaged` on a later day after signup.

Use these standard cohort cuts:

- D1 retention
- D7 retention
- D30 retention

Break down retention by:

- `auth_provider`
- `plan_tier`
- acquired-from-pricing vs direct signup
- activated vs not activated

## Reporting

### GA4 reports

Build these first:

- Landing funnel: `page_view(landing)` -> `cta_click(pricing_start_trial)` -> `sign_up_complete` -> `checkout_start` -> `checkout_success`
- Product activation funnel: `sign_up_complete` -> `dashboard_create` -> `prompt_submit` -> `widget_create`
- Engagement trend: daily users with `workspace_engaged`
- Feature adoption: `widget_template_save`, `widget_template_insert`, `text_annotation_create`

### BigQuery outputs

Use BigQuery for:

- signup cohort retention
- activation-rate by source and plan
- time-to-first-dashboard
- time-to-first-prompt
- relationship between feature adoption and D7 retention

## QA Checklist

- Confirm one `page_view` per route change and no duplicates.
- Confirm `user_id` appears only after login.
- Confirm no event contains prompt text or IDs with unbounded cardinality.
- Confirm checkout success and cancel are deduped on refresh.
- Confirm `workspace_engaged` fires once per session/day, not on every action.
- Validate all core events in DebugView before production release.

## Rollout Order

1. Add root analytics client, manual pageviews, and auth identity.
2. Instrument pricing, auth, and checkout.
3. Instrument dashboards index events.
4. Instrument workspace prompt and widget events.
5. Register GA4 custom dimensions and key events.
6. Turn on BigQuery export and build first retention dashboard.

## Sources

- Manual pageviews and `send_page_view: false`: https://developers.google.com/analytics/devguides/collection/ga4/views?hl=en
- Google tag configuration: https://developers.google.com/tag-platform/gtagjs/configure
- BigQuery export: https://support.google.com/analytics/answer/9358801?hl=en
- Event-scoped custom dimensions: https://support.google.com/analytics/answer/14239696?hl=en
- GA4 limits: https://support.google.com/analytics/answer/12229528?hl=en
- DebugView: https://support.google.com/analytics/answer/7201382?hl=en
- Consent mode overview: https://developers.google.com/tag-platform/security/concepts/consent-mode
