import type { Metadata } from "next";
import { MantineProvider, createTheme } from "@mantine/core";
import ServiceWorkerRegistration from "@/components/ServiceWorkerRegistration";

const theme = createTheme({
  defaultRadius: "xl",
  components: {
    Table: {
      defaultProps: {
        striped: true,
        highlightOnHover: true,
        stripedColor: "rgba(255,255,255,0.03)",
        highlightOnHoverColor: "rgba(255,255,255,0.05)",
        verticalSpacing: "sm",
        fz: "sm",
      },
    },
    Paper: {
      defaultProps: {
        shadow: "md",
      },
    },
    Tooltip: {
      defaultProps: {
        radius: "md",
      },
    },
    NumberInput: { defaultProps: { radius: "sm" } },
    TextInput: { defaultProps: { radius: "sm" } },
    Select: { defaultProps: { radius: "sm" } },
    Textarea: { defaultProps: { radius: "sm" } },
    DateInput: { defaultProps: { radius: "sm" } },
    DatePickerInput: { defaultProps: { radius: "sm" } },
  },
});
import { Notifications } from "@mantine/notifications";
import { AppProvider } from "@/lib/context/AppContext";
import AppShellLayout from "@/components/AppShellLayout";
import "@mantine/core/styles.css";
import "@mantine/charts/styles.css";
import "@mantine/dates/styles.css";
import "@mantine/notifications/styles.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "TQQQ Strategy",
  description: "TQQQ ladder tracker for Schwab and tastytrade accounts",
  appleWebApp: {
    capable: true,
    // Not "black-translucent": iOS 26 standalone draws that from screen y=0 but still subtracts the
    // status bar from the viewport height, stranding a status-bar-tall dead band under the bottom
    // nav that no CSS can reach (WebKit bug 301108). An opaque bar keeps the viewport honest.
    statusBarStyle: "black",
    title: "TQQQ",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#1a1b1e",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <MantineProvider theme={theme} forceColorScheme="dark">
          <AppProvider>
            <Notifications />
            <ServiceWorkerRegistration />
            <AppShellLayout>{children}</AppShellLayout>
          </AppProvider>
        </MantineProvider>
      </body>
    </html>
  );
}
