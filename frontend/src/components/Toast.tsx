"use client";

import { useEffect } from "react";
import { CheckCircle, XCircle, Info } from "lucide-react";

export interface ToastMessage {
  id: number;
  message: string;
  type: "success" | "error" | "info";
}

interface Props {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

const COLORS = {
  success: { bg: "#1E8A3C", icon: CheckCircle },
  error:   { bg: "#D93025", icon: XCircle },
  info:    { bg: "#0082FB", icon: Info },
} as const;

export function ToastContainer({ toasts, onDismiss }: Props) {
  return (
    <div style={{
      position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
      display: "flex", flexDirection: "column", gap: 8, alignItems: "center",
      zIndex: 9999, pointerEvents: "none",
    }}>
      {toasts.map(t => (
        <ToastItem key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: number) => void }) {
  const { bg, icon: Icon } = COLORS[toast.type];

  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), 3500);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  return (
    <div
      className="fade-up"
      style={{
        display: "flex", alignItems: "center", gap: 8,
        background: bg,
        color: "#fff",
        padding: "9px 16px",
        borderRadius: 10,
        boxShadow: "0 4px 20px rgba(0,0,0,0.18)",
        fontSize: 12, fontWeight: 500,
        whiteSpace: "nowrap",
        pointerEvents: "auto",
        cursor: "pointer",
      }}
      onClick={() => onDismiss(toast.id)}
    >
      <Icon style={{ width: 13, height: 13, flexShrink: 0 }} />
      {toast.message}
    </div>
  );
}
