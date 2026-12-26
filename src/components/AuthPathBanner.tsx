import { useEffect, useState } from "react";
import { describeAuthPaths, loadNativeAuthRuntimeConfig } from "@/lib/nativeAuth";

/**
 * On-device diagnostic banner showing which authentication path Google/Apple
 * will use right now (native sheet vs browser fallback). Visible in dev and in
 * native shells (TestFlight / internal builds) so testers can confirm the fix
 * without reading logs. Hidden on the production web build.
 */
export function AuthPathBanner() {
  const [info, setInfo] = useState<ReturnType<typeof describeAuthPaths> | null>(null);

  useEffect(() => {
    let alive = true;
    try {
      setInfo(describeAuthPaths());
      loadNativeAuthRuntimeConfig().finally(() => {
        if (alive) setInfo(describeAuthPaths());
      });
    } catch {
      setInfo(null);
    }
    return () => {
      alive = false;
    };
  }, []);

  if (!info) return null;

  // Show in native shells always; on web only in dev.
  const show = info.native || import.meta.env.DEV;
  if (!show) return null;

  const Row = ({ label, native, path }: { label: string; native: boolean; path: string }) => (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className={native ? "font-semibold text-primary" : "font-semibold text-amber-500"}>
        {native ? "✅ " : "⚠️ "}
        {path}
      </span>
    </div>
  );

  return (
    <div className="mb-4 rounded-xl border border-border bg-card/60 p-3 text-[11px] leading-relaxed">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-bold uppercase tracking-wide text-muted-foreground">Auth path (diagnostic)</span>
        <span className="text-muted-foreground">{info.native ? `native · ${info.platform}` : "web"}</span>
      </div>
      <Row label="Google" native={info.google.native} path={info.google.path} />
      <Row label="Apple" native={info.apple.native} path={info.apple.path} />
      {info.native && (
        <p className={info.signInFeatureInBuild ? "mt-1.5 text-muted-foreground" : "mt-1.5 text-amber-500"}>
          Sign-in feature in this app build: {info.signInFeatureInBuild ? "yes" : "NO — Google and Apple continue in the browser; a new app build is needed for the built-in sheet"}
        </p>
      )}
      {info.native && <p className="mt-1 break-words text-muted-foreground">App features found ({info.features.length}): {info.features.join(", ") || "none"}</p>}
      <p className="mt-1 text-muted-foreground">
        rev {info.rev} · sources: web {info.sources.googleWebClientId} · ios {info.sources.googleIosClientId} · apple {info.sources.appleServicesId}
      </p>
    </div>
  );
}
