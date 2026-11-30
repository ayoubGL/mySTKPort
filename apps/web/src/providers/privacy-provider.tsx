"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";

type PrivacyContextValue = {
  hidden: boolean;
  toggle: () => void;
  setHidden: (value: boolean) => void;
};

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

export function PrivacyProvider({ children }: { children: React.ReactNode }) {
  const [hidden, setHiddenState] = useState(false);

  useEffect(() => {
    setHiddenState(window.localStorage.getItem("compass:hide-amounts") === "1");
  }, []);

  const setHidden = (value: boolean) => {
    setHiddenState(value);
    window.localStorage.setItem("compass:hide-amounts", value ? "1" : "0");
  };

  const value = useMemo<PrivacyContextValue>(
    () => ({ hidden, toggle: () => setHidden(!hidden), setHidden }),
    [hidden],
  );

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

export function usePrivacy(): PrivacyContextValue {
  const context = useContext(PrivacyContext);
  if (!context) {
    throw new Error("usePrivacy must be used inside PrivacyProvider");
  }
  return context;
}
