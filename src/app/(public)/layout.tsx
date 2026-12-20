import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";

import "./public.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-body", display: "swap" });

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <div className={`vl ${display.variable} ${body.variable}`}>{children}</div>;
}
