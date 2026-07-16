import "./globals.css";
import { Suspense } from "react";
import AppShell from "@/components/app-shell";

export const metadata = {
  title: "API Quality Platform",
  description: "AI-native API automation platform",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        {/* AppShell reads ?projectId= via useSearchParams, which requires a Suspense boundary. */}
        <Suspense fallback={null}>
          <AppShell>{children}</AppShell>
        </Suspense>
      </body>
    </html>
  );
}
