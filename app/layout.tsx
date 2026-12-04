import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AD Tool",
  description: "D2C performance marketing command center",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
