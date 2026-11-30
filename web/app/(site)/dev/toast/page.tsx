import type { Metadata } from "next";
import ToastTester from "./ToastTester";

// Dev page: try the "Your clip is ready" toast and its sound without cutting anything. Only works on localhost.

export const metadata: Metadata = { title: "Toast test", robots: { index: false, follow: false } };

export default function ToastTest() {
  return <ToastTester />;
}
