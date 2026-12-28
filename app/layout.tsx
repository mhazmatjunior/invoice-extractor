import "@fontsource-variable/atkinson-hyperlegible-next";
import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Invoice to spreadsheet",
  description: "Turn invoices into a spreadsheet and see which numbers need a second look.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
