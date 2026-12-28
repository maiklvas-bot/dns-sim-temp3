/**
 * Флаг STORE_SCENE приходит отдельным полем `storeScene` в GET /api/simulation-content.
 * Вид «два монитора» открывается только при "on" и окне от 1024 px; иначе старый экран.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";

declare global {
  interface Window {
    /** только dev-сборка: включить вид без серверного флага */
    __DNS_STORE_SCENE__?: "on" | "off";
  }
}

export const DESK_MIN_WIDTH = 1024;

export function useStoreScene(): boolean {
  const { data } = useQuery({
    queryKey: ["/api/simulation-content"],
    queryFn: getQueryFn<{ storeScene?: string }>({ on401: "throw" }),
  });
  const [wide, setWide] = useState(() => window.innerWidth >= DESK_MIN_WIDTH);
  useEffect(() => {
    const update = () => setWide(window.innerWidth >= DESK_MIN_WIDTH);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const override = import.meta.env.DEV ? window.__DNS_STORE_SCENE__ : undefined;
  return wide && (override ?? data?.storeScene) === "on";
}
