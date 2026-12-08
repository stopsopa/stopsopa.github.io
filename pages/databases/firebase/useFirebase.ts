/**
 * This script is not what end user should use.
 * The main interface is implemented in pages/useCustomState.ts in this project
 * Use rather pages/useCustomState.ts as instructed in pages/CUSTOM_STATE_REACT.md (design: pages/CUSTOM_STATE_DESIGN.md)
 *
 * This is the entry of the firebase plugin for react (signature: CustomStateReactPlugin from
 * pages/customState/interface.ts). Twin for node: cliFirebase.ts
 *
 * What is here: only the session - popup with choice of google account, tokens in localStorage,
 * re-authentication on failure. Everything firebase specific about the session has to stay inside this file.
 * What is NOT here anymore:
 * - calls of firebase database sdk: driverWeb.ts (5 raw primitives)
 * - logic of get / set / push / del / fetchMultiple / search* / list / count: pages/customState/createCustomState.ts
 * - database paths: path.ts
 * Don't return from this hook anything what is not part of UseCustomStateReturn.
 */

import { useEffect, useMemo, useState } from "react";

import type { UseCustomStateOptions, UseCustomStateReturn } from "../../useCustomState.ts";

import type { CustomStateDriver } from "../../customState/interface.ts";

import createCustomState from "../../customState/createCustomState.ts";

import createFirebaseWebDriver from "./driverWeb.ts";

import { sectionRoot } from "./path.ts";

// @ts-ignore
import log from "inspc";

// @ts-ignore
import se from "nlab/serializeError";

const th = (msg: string) => new Error(`useFirebase hook error: ${msg}`);

const fix = `
useEffect(() => {

  if (id) {

    // initialise everything here
    refreshList();
  }

}, [id]);
`;

function decodeJwtPayload(token: string | null | undefined): any {
  if (typeof token === "string" && token.trim()) {
    const segments = token.split(".");

    // console.log("expirationData segments", segments);

    if (segments.length === 3) {
      let json: any;

      try {
        json = JSON.parse(atob(segments[1]));
      } catch (e) {
        console.log("expirationData expirationData decoding json error: ", e);
      }

      if (json) {
        json._exp = new Date(json.exp * 1000);

        json._minutes_left = parseInt(String((json.exp - new Date().getTime() / 1000) / 60), 10);

        return json;
      }
    }
  }
}

function logCurrentToken(comment = "", token?: string | null) {
  if (!token) {
    token = localStorage.getItem("idToken");
  }

  console.log("localStorage jwt 'idToken' payload", comment, JSON.stringify(decodeJwtPayload(token), null, 4));
}

let autoTryToReAuthenticate = true;

declare global {
  interface Window {
    firebaseCoreEntry?: () => Promise<any>;
    __refresh?: () => Promise<void>;
    expirationData?: () => any;
  }
}

const getFirebaseCoreEntry = () => {
  if (typeof window.firebaseCoreEntry !== "function") {
    throw new ReferenceError("firebaseCoreEntry is not defined");
  }
  return window.firebaseCoreEntry();
};

/**
 * Wraps every primitive of the driver with re-authentication (what used to be copy pasted in every method):
 * 1. primitive failed (usually expired token) -> onFail() (flips `ready` to false)
 * 2. first failure since the last success: reauth() (popup), wait a second, retry the primitive once
 * 3. failed again (or it was not the first failure): the error goes to the caller
 * Every success arms the automatic re-authentication again.
 */
function withReauth(driver: CustomStateDriver, onFail: () => void, reauth: () => Promise<void>): CustomStateDriver {
  const wrap =
    <A extends any[], R>(name: string, fn: (...args: A) => R | Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        const result = await fn(...args);

        autoTryToReAuthenticate = true;

        return result;
      } catch (e: any) {
        log.dump({
          [`${name}() error:`]: {
            error: se(e),
            args,
            fix,
          },
        });

        onFail();

        if (autoTryToReAuthenticate) {
          autoTryToReAuthenticate = false;

          await reauth();

          await new Promise((res) => setTimeout(res, 1000, undefined));

          const result = await fn(...args);

          autoTryToReAuthenticate = true;

          return result;
        }

        throw e;
      }
    };

  return {
    read: wrap("read", driver.read),
    write: wrap("write", driver.write),
    remove: wrap("remove", driver.remove),
    newKey: wrap("newKey", driver.newKey),
    children: wrap("children", driver.children),
  };
}

/**
 * to see how to use this hook look for firebase.entry.jsx
 *
 * Read more about API: https://firebase.google.com/docs/reference/js
 */
export default function useFirebase<S = any>({ section }: UseCustomStateOptions): UseCustomStateReturn<S> {
  const [error, setError] = useState<any>(false);

  /**
   * email with dots replaced by commas (firebase keys can't have dots) - data is stored under users/<user>/<section>.
   * Defined only when authenticated, so it also drives the `ready` flag. Exposed as `userId`.
   */
  const [user, setUser] = useState<string | undefined>();

  // email of authenticated user as it is, exposed as `username`
  const [username, setUsername] = useState<string | undefined>();

  async function reCreateSession(): Promise<void> {
    try {
      const {
        auth: { getAuth, signInWithPopup, GoogleAuthProvider, signInWithCredential, signOut, getIdToken },
      } = await getFirebaseCoreEntry();

      const auth = getAuth();

      // auth.settings.appVerificationDisabledForTesting = true;
      // auth.settings.sessionDuration = 15; // 15 seconds

      const provider = new GoogleAuthProvider();

      // make security rules for database like this
      // {
      //   "rules": {
      //     "users": {
      //       "$email": {
      //         ".read": true,
      //         ".write": "$email === auth.token.email.replace('.', ',')",
      //       }
      //     }
      //   }
      // }

      // {
      //   "rules": {
      //     "users": {
      //       "$email": {
      //         ".read": "$email === auth.token.email.replace('.', ',')",
      //           ".write": "$email === auth.token.email.replace('.', ',')",
      //       }
      //     }
      //   }
      // }

      let idToken = localStorage.getItem("idToken");

      let accessToken = localStorage.getItem("accessToken");

      async function set() {
        try {
          setError(false);

          const processedUser = auth.currentUser.email.replace(/\./g, ",");

          console.log("current user", auth.currentUser, "processedUser: ", processedUser);

          setUsername(auth.currentUser.email);

          setUser(processedUser);

          if (idToken) {
            logCurrentToken("current");

            window.__refresh = async () => {
              // const idToken = localStorage.getItem("idToken");

              // console.log("expirationData token", token);

              // if (typeof token === "string" && token.trim()) {
              //   const segments = token.split(".");
              //
              //   console.log("expirationData segments", segments);
              //
              //   if (segments.length === 3) {
              //     let json;
              //
              //     try {
              //       json = JSON.parse(atob(segments[1]));
              //     } catch (e) {
              //       console.log("expirationData expirationData decoding json error: ", e);
              //     }
              //
              //     if (json) {
              //       json._exp = new Date(json.exp * 1000);
              //
              //       json._minutes_left = parseInt((json.exp - new Date().getTime() / 1000) / 60, 10);
              //
              //       return json;
              //     }
              //   }
              // }
              //
              // console.log("expirationData", "no data");

              const token = await getIdToken(auth.currentUser, true);

              logCurrentToken("before");

              localStorage.setItem("idToken", token);

              logCurrentToken("after");
            };
          }
        } catch (e: any) {
          e.customMessage = ">>>>>>>>>>Origin: set() method<<<<<<<<<<<<";

          throw e;
        }
      }

      log.dump({
        firebase_first: auth.currentUser,
      });

      if (!auth.currentUser && idToken && accessToken) {
        try {
          log("firebase_try: signInWithCredential");

          const credential = await GoogleAuthProvider.credential(idToken, accessToken);

          log.dump({
            firebase_credential: credential,
          });

          const result = await signInWithCredential(auth, credential); // https://firebase.google.com/docs/auth/web/account-linking#web-version-9_5

          log.dump({
            firebase_mode: "signInWithCredential",
            user: result.user,
          });
        } catch (e: any) {
          log("firebase_catch: signInWithCredential", se(e));

          setError({
            error: {
              mode: "signInWithCredential -> signOut()",
              e: se(e),
              user: auth.currentUser,
              truthy: !!auth.currentUser,
            },
          });

          await signOut(auth); // https://firebase.google.com/docs/auth/web/google-signin#web-version-9_10
        }
      }

      log.dump({
        "auth.currentUser, before second method": auth.currentUser,
      });

      if (auth.currentUser) {
        log("firebase_signInWithCredential success, trigger set()");
      } else {
        log("try: signInWithPopup");

        const result = await signInWithPopup(auth, provider); // https://firebase.google.com/docs/auth/web/google-signin#web-version-8_4

        const credential = GoogleAuthProvider.credentialFromResult(result);

        idToken = credential.idToken;

        accessToken = credential.accessToken;

        var user = result.user;

        log.dump({
          mode: "signInWithPopup",
          idToken,
          accessToken,
          user,
          result,
        });

        if (idToken) {
          localStorage.setItem("idToken", idToken);
        }

        if (accessToken) {
          localStorage.setItem("accessToken", accessToken);
        }
      }

      await set();
    } catch (e: any) {
      log("catch: signInWithPopup", se(e));

      setError({
        error: {
          mode: "signInWithPopup",
          e: se(e),
        },
      });
    }
  }

  useEffect(() => {
    reCreateSession();
  }, []);

  /**
   * THE INTERFACE (get, set, del, push, fetchMultiple, searchByKey, searchByValue, searchObjects, list, count):
   * generic logic from createCustomState() on top of the firebase driver for the browser, every primitive of the
   * driver guarded by re-authentication.
   * Recreated only when the user or the section changes - so the methods are stable between renders.
   * Called before authentication is finished (ready: false) methods reject with "not authenticated" error.
   */
  const state = useMemo(
    () =>
      createCustomState<S>({
        driver: withReauth(createFirebaseWebDriver(getFirebaseCoreEntry), () => setUser(undefined), reCreateSession),
        // https://firebase.google.com/docs/reference/security/database#replacesubstring_replacement
        root: () => {
          if (user) {
            return sectionRoot(user, section);
          }

          throw th(`not authenticated yet - wait for "ready: true" before calling methods of the state`);
        },
      }),
    [user, section]
  );

  const expirationData = () => {
    // https://firebase.google.com/docs/auth/admin/manage-cookies
    // api v9 https://firebase.google.com/docs/reference/js/auth.md#getidtoken
    // https://firebase.google.com/docs/reference/js/v8/firebase.User#getidtoken
    // https://firebase.google.com/docs/reference/js/auth.user.md#usergetidtoken
    const token = localStorage.getItem("idToken");

    const payload = decodeJwtPayload(token);

    if (payload) {
      return payload;
    }

    console.log("expirationData", "no data");
  };

  // debugging helper available only from the browser console - deliberately not part of the returned interface
  window.expirationData = expirationData;

  // only what is defined in UseCustomStateReturn (pages/useCustomState.ts)
  return {
    ready: Boolean(user),
    error,
    username,
    userId: user,
    ...state,
    signIn: reCreateSession,
    signOut: async function (): Promise<void> {
      log("destroy session");

      const {
        auth: { getAuth, signOut },
      } = await getFirebaseCoreEntry();

      const auth = getAuth();

      await signOut(auth);

      log("destroy idToken in localstorage");

      localStorage.removeItem("idToken");
      localStorage.removeItem("accessToken");

      // flips ready to false
      setUser(undefined);
      setUsername(undefined);
    },
  };
}
