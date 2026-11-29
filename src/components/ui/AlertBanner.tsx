import React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

export type AlertTone = "error" | "warning" | "success" | "info";

interface AlertBannerProps {
  tone: AlertTone;
  title?: string;
  message: string;
  id?: string;
}

const TONE_STYLES: Record<AlertTone, string> = {
  error: "border-rose-200 border-l-4 border-l-rose-600 bg-rose-50/90 text-rose-950",
  warning: "border-amber-200 border-l-4 border-l-amber-600 bg-amber-50/90 text-amber-950",
  success: "border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/90 text-emerald-950",
  info: "border-indigo-200 border-l-4 border-l-indigo-600 bg-indigo-50/90 text-indigo-950",
};

const ICON_COLOR: Record<AlertTone, string> = {
  error: "text-rose-700",
  warning: "text-amber-700",
  success: "text-emerald-700",
  info: "text-indigo-700",
};

export function AlertBanner({ tone, title, message, id }: AlertBannerProps) {
  const Icon =
    tone === "error"
      ? AlertCircle
      : tone === "warning"
        ? AlertTriangle
        : tone === "success"
          ? CheckCircle2
          : Info;
  const role = tone === "error" ? "alert" : "status";
  const ariaLive = tone === "error" ? "assertive" : "polite";

  return (
    <div
      id={id}
      role={role}
      aria-live={ariaLive}
      className={`flex items-start gap-3 rounded-xl border p-4 text-sm shadow-xs ${TONE_STYLES[tone]}`}
    >
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${ICON_COLOR[tone]}`} aria-hidden="true" />
      <div className="space-y-0.5">
        {title ? <p className="font-semibold tracking-tight">{title}</p> : null}
        <p className="leading-relaxed">{message}</p>
      </div>
    </div>
  );
}
