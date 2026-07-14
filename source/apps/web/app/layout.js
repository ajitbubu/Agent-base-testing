import "./globals.css";

export const metadata = {
  title: "API Quality Platform",
  description: "AI-native API automation platform starter"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
