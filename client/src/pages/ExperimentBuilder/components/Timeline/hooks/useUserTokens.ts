import { useEffect, useState } from "react";
import { auth, subscribeToAuth } from "../../../../../lib/firebase";
import { getStorageCatalog, type StorageOption } from "../../../../../lib/storageConnections";

export type UserTokens = {
  drive: boolean;
  dropbox: boolean;
  osf: boolean;
  github: boolean;
  storageOptions?: StorageOption[];
};

const EMPTY_TOKENS: UserTokens = {
  drive: false,
  dropbox: false,
  osf: false,
  github: false,
};

export async function getUserTokens(uid: string): Promise<UserTokens> {
  const user = auth?.currentUser;
  if (user?.uid === uid) {
    const catalog = await getStorageCatalog(user);
    if (catalog) {
      return {
        ...EMPTY_TOKENS,
        github: catalog.githubConnected,
        storageOptions: catalog.providers.filter(({ connected, publishable }) => connected && publishable)
          .map(({ id, name }) => ({ id, name })),
      };
    }
  }
  const cacheKey = `userTokens_${uid}`;
  const cacheTtl = 5 * 60 * 1000;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const { tokens, ts } = JSON.parse(cached);
      if (Date.now() - ts < cacheTtl) return tokens;
    }
  } catch {
    // Ignore malformed or unavailable cache entries and load fresh tokens.
  }

  try {
    const { doc, getDoc } = await import("firebase/firestore");
    const { db } = await import("../../../../../lib/firebase");
    if (!db) return EMPTY_TOKENS;
    const docSnapshot = await getDoc(doc(db, "users", uid));
    if (!docSnapshot.exists()) {
      localStorage.setItem(
        cacheKey,
        JSON.stringify({ tokens: EMPTY_TOKENS, ts: Date.now() }),
      );
      return EMPTY_TOKENS;
    }
    const data = docSnapshot.data();
    const tokens = {
      drive: !!data.googleDriveTokens,
      dropbox: !!data.dropboxTokens,
      osf: !!data.osfTokens || Boolean(data.osfToken && data.osfTokenValid),
      github: !!data.githubTokens,
    };
    localStorage.setItem(cacheKey, JSON.stringify({ tokens, ts: Date.now() }));
    return tokens;
  } catch {
    return EMPTY_TOKENS;
  }
}

export function useUserTokens() {
  const [userTokens, setUserTokens] = useState<UserTokens | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let revision = 0;
    const unsubscribe = subscribeToAuth((firebaseUser) => {
      const request = ++revision;
      setUnavailable(false);
      setUserTokens(null);
      if (firebaseUser?.uid) {
        getUserTokens(firebaseUser.uid).then((tokens) => {
          if (request === revision) setUserTokens(tokens);
        }, () => {
          if (request === revision) setUnavailable(true);
        });
      }
    });
    return () => { revision++; unsubscribe(); };
  }, []);

  const isDisabledByTokens = () =>
    !unavailable && !(
      userTokens?.github &&
      (userTokens.storageOptions ? userTokens.storageOptions.length > 0 : userTokens.drive || userTokens.dropbox || userTokens.osf)
    );
  return { getUserTokens, isDisabledByTokens };
}
