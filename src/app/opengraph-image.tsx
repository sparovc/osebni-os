import { ImageResponse } from "next/og";

// The picture a shared link shows (chat apps, social sites). Built once at deploy time.
export const alt = "Personal OS: calendar, tasks, notes, weather and a morning briefing";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PILLS = ["Today", "Calendar", "Tasks", "Study", "Garage", "Kitchen"];

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0d0d10", color: "#f1f1ec", padding: 64 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            padding: "36px 44px",
            borderRadius: 36,
            border: "2px solid #2b2b31",
            background: "linear-gradient(135deg, #2a2b31, #141418)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 110, fontWeight: 700, letterSpacing: -4, lineHeight: 1 }}>Personal OS</div>
            <div style={{ fontSize: 34, color: "#9a9aa3", marginTop: 14 }}>Your day in one place</div>
          </div>
          <div style={{ fontSize: 76, fontWeight: 700, color: "#d4ff3a", lineHeight: 1 }}>3°</div>
        </div>
        <div style={{ display: "flex", gap: 14, marginTop: 34 }}>
          {PILLS.map((p, i) => (
            <div
              key={p}
              style={{
                display: "flex",
                fontSize: 28,
                padding: "12px 26px",
                borderRadius: 999,
                border: `2px solid ${i === 0 ? "#f1f1ec" : "#2b2b31"}`,
                background: i === 0 ? "#f1f1ec" : "#18181c",
                color: i === 0 ? "#0d0d10" : "#f1f1ec",
                boxShadow: i === 0 ? "5px 5px 0 #2433ff" : "none",
              }}
            >
              {p}
            </div>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 34,
            padding: "26px 34px",
            borderRadius: 26,
            background: "#d4ff3a",
            color: "#111",
          }}
        >
          <div style={{ fontSize: 24, color: "#333" }}>Briefing</div>
          <div style={{ fontSize: 34, marginTop: 6 }}>Lecture at 10:45, leave by 10:05. Dry, 3° to 7°.</div>
        </div>
      </div>
    ),
    size,
  );
}
