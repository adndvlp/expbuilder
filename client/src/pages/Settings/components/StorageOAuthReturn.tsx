import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { getIntegration } from "../../../lib/integrations";
import { exchangeStorageOAuth } from "../../../lib/storageConnections";

export function StorageOAuthReturn() {
  const { provider = "" } = useParams();
  const [parameters] = useSearchParams();
  const navigate = useNavigate();
  const code = parameters.get("code");
  const state = parameters.get("state");
  const authorizationError = parameters.get("error");
  const integration = getIntegration(provider);
  const path = integration?.webPath;
  const [error, setError] = useState("");
  const pending = useRef<{ state: string; response: ReturnType<typeof exchangeStorageOAuth> } | null>(null);

  useEffect(() => {
    if (!code || !state || !path || authorizationError) return;
    if (pending.current?.state !== state) {
      pending.current = {
        state,
        response: exchangeStorageOAuth(provider, code, state, `${window.location.origin}${path}`),
      };
    }
    let active = true;
    pending.current.response.then(({ legacyUrl }) => {
      if (!active) return;
      if (legacyUrl) window.location.assign(legacyUrl);
      else navigate("/settings", { replace: true });
    }, (failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "Could not complete storage authorization");
    });
    return () => { active = false; };
  }, [authorizationError, code, navigate, path, provider, state]);

  const message = error || (authorizationError ? "Storage authorization was declined" : "");
  const failure = message || (!code || !state || !path ? "Invalid storage callback" : "");
  return (
    <div className="settings-bg">
      <div className="settings-container">
        <p role={failure ? "alert" : "status"}>{failure || `Connecting ${integration?.name}…`}</p>
        {failure && <button onClick={() => navigate("/settings", { replace: true })}>Back to Settings</button>}
      </div>
    </div>
  );
}
