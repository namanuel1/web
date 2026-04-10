import { DashboardTransitionProvider } from "./components/DashboardTransitionProvider";

export default function DashboardsLayout({ children }: { children: React.ReactNode }) {
  return (
    <DashboardTransitionProvider>
      <div style={{ fontFamily: "var(--font-lora)" }}>
        {children}
      </div>
    </DashboardTransitionProvider>
  );
}
