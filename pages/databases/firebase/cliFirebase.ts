/**
 * Entry of the firebase plugin for node (signature: CustomStateCliPlugin from pages/customState/interface.ts).
 * Twin for react: useFirebase.ts
 *
 * This script is not what end user should use - import pages/cliCustomState.ts, it chooses the plugin.
 *
 * Steps:
 * 1. firebase-admin app from service account in env vars (lib.ts: FB_CLIENT_EMAIL, FB_PRIVATE_KEY, FB_PROJECT_ID, ...)
 * 2. driverAdmin.ts on its database
 * 3. createCustomState() with root users/<user>/<section> - user from options or FB_EMAIL env var
 *
 * No interactive session here: service account is authenticated on the first request, so what is returned
 * is ready to use immediately.
 *
 * WARNING: close() deletes the default firebase-admin app, which is shared by all states created by this function
 * in the process. Call it once, at the end.
 */
import type { CliCustomState, CliCustomStateOptions } from "../../customState/interface.ts";

import createCustomState from "../../customState/createCustomState.ts";

import createFirebaseAdminDriver from "./driverAdmin.ts";

import { sectionRoot } from "./path.ts";

import { getFirebase, deleteApp } from "./lib.ts";

export default async function cliFirebase<S = any>({
  section,
  user,
}: CliCustomStateOptions): Promise<CliCustomState<S>> {
  // email: already with dots replaced by commas
  const { app, db, email } = getFirebase(user ? { email: user } : undefined);

  const state = createCustomState<S>({
    driver: createFirebaseAdminDriver(db),
    root: sectionRoot(email, section),
  });

  return {
    ...state,
    userId: email,
    close: () => deleteApp(app),
  };
}
