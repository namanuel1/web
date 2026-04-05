export interface SavedWidget {
  id: string;
  title: string;
  description: string;
  type?: "react" | "html" | "text";
  code: string;
  html?: string;
  defaultSize?: { w: number; h: number } | null;
  defaultState?: Record<string, unknown>;
  sourceDashboardId?: string | null;
  sourceWidgetId?: string | null;
}
