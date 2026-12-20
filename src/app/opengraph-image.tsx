import { ImageResponse } from "next/og";

export const alt = "Virelantic. Know what to fix next.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Share image for links to the public site. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#04070a", color: "#f4fff8", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <svg width="72" height="72" viewBox="0 0 160 160">
          <path d="M25 28 L57 83 L80 122 L103 83 L135 28" fill="none" stroke="#103B24" strokeWidth="28" />
          <path d="M25 28 L57 83 L80 122" fill="none" stroke="#00FF66" strokeWidth="12" />
          <path d="M135 28 L103 83 L80 122" fill="none" stroke="#B9FFD6" strokeWidth="12" />
        </svg>
        <div style={{ fontSize: 40, color: "#b9ffd6" }}>Virelantic</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 112, fontWeight: 700, letterSpacing: -4, lineHeight: 1 }}>Know what to fix next.</div>
        <div style={{ marginTop: 28, fontSize: 34, color: "#abc4b6" }}>Website, search and AI readiness audits for U.S. businesses</div>
      </div>
      <div style={{ display: "flex", width: 220, height: 10, background: "#00ff66" }} />
    </div>,
    size,
  );
}
