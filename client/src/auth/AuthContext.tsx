import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiRequest } from "../api/client.js";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "builder" | "admin";
  workspaceIds: string[];
}

interface Credentials {
  email: string;
  password: string;
}

interface Registration extends Credentials {
  name: string;
  workspaceName: string;
}

interface AuthResponse {
  accessToken: string;
  tokenType: "Bearer";
  user: AuthUser;
}

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  loading: boolean;
  login: (credentials: Credentials) => Promise<void>;
  register: (registration: Registration) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const storageKey = "kritix.accessToken";

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(readStoredToken);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(Boolean(token));

  useEffect(() => {
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void apiRequest<{ user: AuthUser }>("/api/auth/me", { signal: controller.signal }, token)
      .then((result) => setUser(result.user))
      .catch(() => {
        if (controller.signal.aborted) return;
        setToken(null);
        setUser(null);
        try { window.localStorage.removeItem(storageKey); } catch { /* Storage may be disabled by the browser. */ }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token]);

  const acceptResponse = useCallback((response: AuthResponse): void => {
    setToken(response.accessToken);
    setUser(response.user);
    setLoading(false);
    try { window.localStorage.setItem(storageKey, response.accessToken); } catch { /* Keep the session in memory when storage is unavailable. */ }
  }, []);

  const login = useCallback(async (credentials: Credentials): Promise<void> => {
    const result = await apiRequest<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(credentials),
    });
    acceptResponse(result);
  }, [acceptResponse]);

  const register = useCallback(async (registration: Registration): Promise<void> => {
    const result = await apiRequest<AuthResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(registration),
    });
    acceptResponse(result);
  }, [acceptResponse]);

  const logout = useCallback((): void => {
    setToken(null);
    setUser(null);
    try { window.localStorage.removeItem(storageKey); } catch { /* The in-memory session is still cleared. */ }
  }, []);

  const value = useMemo(() => ({ token, user, loading, login, register, logout }), [token, user, loading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside an AuthProvider.");
  return value;
}
