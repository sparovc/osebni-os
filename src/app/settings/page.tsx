"use client";

import Link from "next/link";
import SettingsPanel from "@/components/SettingsPanel";

/** Settings as a page (first sign-in, links from notifications); the dashboard opens the same panel as a drawer. */
export default function Settings() {
  return (
    <div className="app settings">
      <header className="bar">
        <Link href="/" className="back">
          ← Back
        </Link>
        <h1>Settings</h1>
      </header>
      <SettingsPanel onboarding />
    </div>
  );
}
