"use client";
import { useEffect } from "react";
import { markNotificationsSeenAction } from "@/app/admin/actions/notifications";

export function MarkSeenOnView() {
  useEffect(() => {
    markNotificationsSeenAction().catch(() => undefined);
  }, []);
  return null;
}
