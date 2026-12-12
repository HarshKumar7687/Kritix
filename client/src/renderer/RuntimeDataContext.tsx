import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { AppNotificationDefinition, NotificationKind } from "@kritix/shared";

export interface RuntimeToast {
  id: string;
  title: string;
  message: string;
  kind: NotificationKind;
}

export interface RuntimeNotificationsContextValue {
  notifications: AppNotificationDefinition[];
  unreadCount: number;
  toasts: RuntimeToast[];
  loading: boolean;
  pushToast: (toast: Omit<RuntimeToast, "id">) => void;
  dismissToast: (id: string) => void;
  ingestActionNotifications: (items?: AppNotificationDefinition[], fallback?: Omit<RuntimeToast, "id">) => void;
  refreshNotifications: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;
}

const defaultNotificationsContext: RuntimeNotificationsContextValue = {
  notifications: [],
  unreadCount: 0,
  toasts: [],
  loading: false,
  pushToast: () => undefined,
  dismissToast: () => undefined,
  ingestActionNotifications: () => undefined,
  refreshNotifications: async () => undefined,
  markAsRead: async () => undefined,
  markAllAsRead: async () => undefined,
  deleteNotification: async () => undefined,
};

const RuntimeDataTokenContext = createContext<string | null>(null);
const RuntimeDataRefreshContext = createContext<{ revision: number; refresh: () => void }>({ revision: 0, refresh: () => undefined });
const RuntimeNotificationsContext = createContext<RuntimeNotificationsContextValue | null>(null);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function RuntimeNotificationProvider({ appSlug, token, children }: { appSlug: string; token: string | null; children: ReactNode }) {
  const [notifications, setNotifications] = useState<AppNotificationDefinition[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<RuntimeToast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<RuntimeToast, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((current) => [{ ...toast, id }, ...current].slice(0, 4));
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const refreshNotifications = useCallback(async (): Promise<void> => {
    if (!token || !appSlug) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`/api/runtime/${encodeURIComponent(appSlug)}/notifications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return;
      const payload: unknown = await response.json().catch(() => undefined);
      if (!isObject(payload) || !isObject(payload.data)) return;
      if (Array.isArray(payload.data.notifications)) {
        setNotifications(payload.data.notifications as AppNotificationDefinition[]);
      }
      if (typeof payload.data.unreadCount === "number") {
        setUnreadCount(payload.data.unreadCount);
      }
    } catch {
      // Notification polling failures should not interrupt app usage.
    } finally {
      setLoading(false);
    }
  }, [appSlug, token]);

  useEffect(() => {
    void refreshNotifications();
    if (!token) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshNotifications();
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [refreshNotifications, token]);

  const ingestActionNotifications = useCallback((items?: AppNotificationDefinition[], fallback?: Omit<RuntimeToast, "id">) => {
    if (items && items.length > 0) {
      setNotifications((current) => {
        const existingIds = new Set(current.map((entry) => entry.id));
        const fresh = items.filter((entry) => !existingIds.has(entry.id));
        return [...fresh, ...current].slice(0, 50);
      });
      setUnreadCount((current) => current + items.filter((entry) => !entry.isRead).length);
      for (const item of items.slice(0, 2)) {
        pushToast({ title: item.title, message: item.message, kind: item.kind });
      }
      return;
    }
    if (fallback) {
      pushToast(fallback);
    }
  }, [pushToast]);

  const markAsRead = useCallback(async (notificationId: string): Promise<void> => {
    if (!token || !appSlug) return;
    setNotifications((current) => current.map((item) => item.id === notificationId ? { ...item, isRead: true } : item));
    setUnreadCount((current) => Math.max(0, current - 1));
    try {
      const response = await fetch(`/api/runtime/${encodeURIComponent(appSlug)}/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return;
      const payload: unknown = await response.json().catch(() => undefined);
      if (isObject(payload) && isObject(payload.data) && typeof payload.data.unreadCount === "number") {
        setUnreadCount(payload.data.unreadCount);
      }
    } catch {
      void refreshNotifications();
    }
  }, [appSlug, refreshNotifications, token]);

  const markAllAsRead = useCallback(async (): Promise<void> => {
    if (!token || !appSlug) return;
    setNotifications((current) => current.map((item) => ({ ...item, isRead: true })));
    setUnreadCount(0);
    try {
      await fetch(`/api/runtime/${encodeURIComponent(appSlug)}/notifications/read-all`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      void refreshNotifications();
    }
  }, [appSlug, refreshNotifications, token]);

  const deleteNotification = useCallback(async (notificationId: string): Promise<void> => {
    if (!token || !appSlug) return;
    setNotifications((current) => {
      const target = current.find((item) => item.id === notificationId);
      if (target && !target.isRead) setUnreadCount((count) => Math.max(0, count - 1));
      return current.filter((item) => item.id !== notificationId);
    });
    try {
      await fetch(`/api/runtime/${encodeURIComponent(appSlug)}/notifications/${encodeURIComponent(notificationId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      void refreshNotifications();
    }
  }, [appSlug, refreshNotifications, token]);

  return (
    <RuntimeNotificationsContext.Provider value={{
      notifications,
      unreadCount,
      toasts,
      loading,
      pushToast,
      dismissToast,
      ingestActionNotifications,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      deleteNotification,
    }}>
      {children}
    </RuntimeNotificationsContext.Provider>
  );
}

export function RuntimeDataProvider({ token, children }: { token?: string | null | undefined; children: ReactNode }) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((current) => current + 1), []);
  return <RuntimeDataTokenContext.Provider value={token ?? null}>
    <RuntimeDataRefreshContext.Provider value={{ revision, refresh }}>{children}</RuntimeDataRefreshContext.Provider>
  </RuntimeDataTokenContext.Provider>;
}

export function useRuntimeDataToken(): string | null {
  return useContext(RuntimeDataTokenContext);
}

export function useRuntimeDataRefresh(): { revision: number; refresh: () => void } {
  return useContext(RuntimeDataRefreshContext);
}

export function useRuntimeNotifications(): RuntimeNotificationsContextValue {
  return useContext(RuntimeNotificationsContext) ?? defaultNotificationsContext;
}
