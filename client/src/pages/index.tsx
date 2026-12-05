import { createHashRouter } from "react-router";
import AppLayout from "../components/AppLayout";
import Dashboard from "./Dashboard";
import ExperimentBuilder from "./ExperimentBuilder";
import PluginsProvider from "./ExperimentBuilder/providers/PluginsProvider";
import DevModeProvider from "./ExperimentBuilder/providers/DevModeProvider";
// import ProtectedRoute from "../components/ProtectedRoute";
import LandingPage from "./LandingPage";
import Register from "./Auth/Register";
import Login from "./Auth/Login";
import ErrorDetail from "./ErrorDetail";
import Settings from "./Settings";
import GoogleDriveCallback from "./Settings/GoogleDrive/GoogleDriveCallback";
import DropboxCallback from "./Settings/Dropbox/DropboxCallback";
import GithubCallback from "./Settings/Github/GithubCallback";
import OsfCallback from "./Settings/OsfCallback";
import { StorageOAuthReturn } from "./Settings/components/StorageOAuthReturn";
import { integrations } from "../lib/integrations";
import ExperimentPanel from "./ExperimentPanel";
import Docs from "./Docs";

// import ProtectedRoute from "../components/ProtectedRoute";

const { pathname, search, hash } = window.location;
const callback = integrations.find(({ webPath }) => webPath === pathname);
if (!hash && callback && search) {
  const parameters = new URLSearchParams(search);
  const path = callback.kind === "storage" && (parameters.has("code") || parameters.has("error"))
    ? `/oauth/storage/${callback.id}`
    : callback.webPath;
  window.history.replaceState(window.history.state, "", `/#${path}${search}`);
}

const router = createHashRouter([
  {
    element: <AppLayout />,
    errorElement: <ErrorDetail />,
    children: [
      {
        path: "/",
        element: <LandingPage />,
      },
      {
        path: "/auth/register",
        element: <Register />,
      },
      {
        path: "/auth/login",
        element: <Login />,
      },
      {
        path: "/home",
        element: (
          // <ProtectedRoute>
          <Dashboard />
          // </ProtectedRoute>
        ),
      },
      {
        path: "/settings",
        element: (
          // <ProtectedRoute>
          <Settings />
          // </ProtectedRoute>
        ),
      },
      {
        path: "/google-drive-callback",
        element: <GoogleDriveCallback />,
      },
      {
        path: "/dropbox-callback",
        element: <DropboxCallback />,
      },
      {
        path: "/github-callback",
        element: <GithubCallback />,
      },
      {
        path: "/oauth/storage/:provider",
        element: <StorageOAuthReturn />,
      },
      {
        path: "/oauth/osf/callback",
        element: <OsfCallback />,
      },
      {
        path: "/docs",
        element: <Docs />,
      },
      {
        path: "/home/experiment/:id",
        element: <ExperimentPanel />,
      },
      {
        path: "/home/experiment/:id/builder",
        element: (
          <DevModeProvider>
            <PluginsProvider>
              <ExperimentBuilder />
            </PluginsProvider>
          </DevModeProvider>
        ),
      },
    ],
  },
]);

export default router;
