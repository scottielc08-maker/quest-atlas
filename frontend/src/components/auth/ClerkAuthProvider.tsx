import { dark } from "@clerk/ui/themes";
import { ClerkProvider, useAuth } from "@clerk/react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { setAuthTokenGetter } from "@/lib/api";

const appearance = {
  theme: dark,
  variables: {
    colorPrimary: "#ff2a85",
    colorPrimaryForeground: "#08070d",
    colorBackground: "#110e1a",
    colorForeground: "#f8f4fb",
    colorInput: "#181325",
    colorInputForeground: "#f8f4fb",
    colorBorder: "#3b2b52",
    fontFamily: "DM Sans, sans-serif",
    borderRadius: "0.35rem",
  },
  captcha: { theme: "dark" as const },
};

function AuthTokenBridge({ children }: { children: ReactNode }) {
  const { getToken } = useAuth();
  useEffect(() => {
    setAuthTokenGetter(getToken);
    return () => setAuthTokenGetter(null);
  }, [getToken]);
  return children;
}

export default function ClerkAuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [config, setConfig] = useState<{ enabled: boolean; publishable_key: string; proxy_url?: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async (attempt = 0) => {
      try {
        const response = await fetch("/api/clerk/config");
        const next = (await response.json()) as typeof config;
        if (next?.enabled) {
          if (!cancelled) setConfig(next);
          return;
        }
      } catch {
        // Keep retrying while the backend is restarting.
      }
      if (cancelled) return;
      if (attempt >= 20) return setUnavailable(true);
      window.setTimeout(() => void load(attempt + 1), 1500);
    };
    void load();
    return () => { cancelled = true; };
  }, []);

  if (unavailable) {
    return <main className="grid min-h-svh place-items-center bg-[#08070d] px-6 text-zinc-200"><p data-testid="auth-unavailable-message">Sign-in is unavailable right now. Refresh to reconnect to the radar.</p></main>;
  }
  if (!config) {
    return <main className="grid min-h-svh place-items-center bg-[#08070d] text-pink-300"><p data-testid="auth-loading-message" className="font-mono text-xs uppercase tracking-[0.28em]">Establishing secure uplink…</p></main>;
  }
  return (
    <ClerkProvider
      publishableKey={config.publishable_key}
      proxyUrl={config.proxy_url || undefined}
      appearance={appearance}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      afterSignOutUrl="/"
    >
      <AuthTokenBridge>{children}</AuthTokenBridge>
    </ClerkProvider>
  );
}
