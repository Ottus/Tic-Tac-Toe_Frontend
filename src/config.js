// Connection configuration for LAN vs online play.

export const CONNECTION_MODES = {
  LAN: "lan",
  ONLINE: "online",
};

// LAN games run the backend (server.js) on the same machine that serves
// this page, on port 3000. Using window.location.hostname means the same
// code works on localhost and on every device in the local network.
export function getLanServerUrl() {
  return `http://${window.location.hostname}:3000`;
}

// Online games use a publicly hosted backend. Set VITE_SERVER_URL in your
// environment (Netlify env vars, or .env.production for local builds) to the
// deployed server.js URL, e.g. https://your-server.onrender.com
export function getOnlineServerUrl() {
  return (import.meta.env.VITE_SERVER_URL || "").trim().replace(/\/+$/, "");
}

export function getServerUrl(mode) {
  return mode === CONNECTION_MODES.ONLINE
    ? getOnlineServerUrl()
    : getLanServerUrl();
}

// Pick a sensible default: local/private hosts play on LAN, public hosts
// (e.g. the Netlify deployment) play online.
export function getDefaultMode() {
  const host = window.location.hostname;
  const isLocal =
    host === "localhost" ||
    host === "127.0.0.1" ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);

  return isLocal ? CONNECTION_MODES.LAN : CONNECTION_MODES.ONLINE;
}
