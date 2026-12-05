import integrations from "./integrations.json" with { type: "json" };

export function getOAuthIntegration(id) {
  return integrations.find((entry) => entry.id === id) ?? null;
}

export function listOAuthIntegrations() {
  return integrations.slice();
}

export function getConfiguredClientIds() {
  return Object.fromEntries(integrations.flatMap(({ id, envPrefix }) => {
    const clientId = process.env[`${envPrefix}_CLIENT_ID`];
    return clientId ? [[id, clientId]] : [];
  }));
}
