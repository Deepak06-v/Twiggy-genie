"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, getStoredToken, setStoredToken } from "@/lib/api";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudgetInr: number;
  isEvalUser: boolean;
}

export interface DatasetInfo {
  mode: "mock" | "official";
  activeSource: "mock" | "official";
  isOfficialDataLoaded: boolean;
  restaurantCount: number;
  dishCount: number;
  intentCount: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  loading: boolean;
  datasetInfo: DatasetInfo | null;
  refreshUser: () => Promise<void>;
  setAuth: (token: string, user: UserProfile) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [datasetInfo, setDatasetInfo] = useState<DatasetInfo | null>(null);

  const loadDataset = useCallback(async () => {
    try {
      const info = await apiFetch<DatasetInfo>("/api/dataset/info", { token: null });
      setDatasetInfo(info);
    } catch {
      // ignore if API offline temporarily
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const stored = getStoredToken();
    if (!stored) {
      setUser(null);
      setToken(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch<{ user: UserProfile }>("/api/auth/me", { token: stored });
      setUser(res.user);
      setToken(stored);
    } catch {
      setStoredToken(null);
      setUser(null);
      setToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDataset();
    void refreshUser();
  }, [loadDataset, refreshUser]);

  const setAuth = useCallback((nextToken: string, nextUser: UserProfile) => {
    setStoredToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (token) await apiFetch("/api/auth/logout", { method: "POST", token });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setToken(null);
    setUser(null);
  }, [token]);

  return (
    <AuthContext.Provider value={{ user, token, loading, datasetInfo, refreshUser, setAuth, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
