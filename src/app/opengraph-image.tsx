import { ImageResponse } from "next/og";
import { PORTFOLIO } from "@/data/portfolio";

export const alt = `${PORTFOLIO.name} — ${PORTFOLIO.role}`;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#09090b",
          color: "#fafafa",
          padding: "72px",
          fontFamily: "sans-serif",
          backgroundImage:
            "radial-gradient(ellipse 65% 45% at 50% 0%, rgba(16, 185, 129, 0.16), transparent)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "48px",
              height: "48px",
              borderRadius: "10px",
              border: "1px solid rgba(255,255,255,0.16)",
              backgroundColor: "#111114",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            {PORTFOLIO.monogram}
          </div>
          <span style={{ fontSize: "24px", color: "#a1a1aa" }}>
            {PORTFOLIO.name}
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: "56px",
              fontWeight: 600,
              letterSpacing: "-0.03em",
              lineHeight: 1.1,
              maxWidth: "960px",
            }}
          >
            {`${PORTFOLIO.headlineLead} ${PORTFOLIO.headlineRest}`}
          </div>
          <div style={{ fontSize: "26px", color: "#10b981" }}>
            {PORTFOLIO.role}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: "20px",
            color: "#71717a",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            paddingTop: "28px",
          }}
        >
          <span>{PORTFOLIO.email}</span>
          <span>{PORTFOLIO.location}</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
