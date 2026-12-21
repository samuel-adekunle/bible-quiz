import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, type Auth } from 'firebase/auth';
import { getDatabase, type Database } from 'firebase/database';

const requiredEntries: ReadonlyArray<readonly [string, string | undefined]> = [
  ['VITE_FIREBASE_API_KEY', import.meta.env.VITE_FIREBASE_API_KEY],
  ['VITE_FIREBASE_AUTH_DOMAIN', import.meta.env.VITE_FIREBASE_AUTH_DOMAIN],
  ['VITE_FIREBASE_DATABASE_URL', import.meta.env.VITE_FIREBASE_DATABASE_URL],
  ['VITE_FIREBASE_PROJECT_ID', import.meta.env.VITE_FIREBASE_PROJECT_ID],
  ['VITE_FIREBASE_STORAGE_BUCKET', import.meta.env.VITE_FIREBASE_STORAGE_BUCKET],
  ['VITE_FIREBASE_MESSAGING_SENDER_ID', import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID],
  ['VITE_FIREBASE_APP_ID', import.meta.env.VITE_FIREBASE_APP_ID],
];

const missingEnv = requiredEntries
  .filter(([, value]) => !value?.trim())
  .map(([name]) => name);

export const firebaseConfigError: string | null =
  missingEnv.length > 0
    ? `Missing required environment variable${missingEnv.length > 1 ? 's' : ''}: ${missingEnv.join(', ')}. Copy .env.example to .env.local and fill in your Firebase project settings.`
    : null;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? '',
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL?.trim() ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ?? '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() ?? '',
};

export const app: FirebaseApp | null = firebaseConfigError
  ? null
  : !getApps().length
    ? initializeApp(firebaseConfig)
    : getApp();

export const database: Database | null = app ? getDatabase(app) : null;
export const auth: Auth | null = app ? getAuth(app) : null;

let authPromise: Promise<string> | null = null;

export function ensureAnonymousAuth(): Promise<string> {
  if (!auth) {
    return Promise.reject(new Error(firebaseConfigError ?? 'Firebase Auth is not configured.'));
  }
  if (auth.currentUser) {
    return Promise.resolve(auth.currentUser.uid);
  }
  if (authPromise) {
    return authPromise;
  }

  const authInstance = auth;
  authPromise = new Promise<string>((resolve, reject) => {
    let settled = false;
    const finishError = (err: unknown): void => {
      if (settled) return;
      settled = true;
      authPromise = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const unsubscribe = onAuthStateChanged(
      authInstance,
      (user) => {
        unsubscribe();
        if (settled) return;
        if (user) {
          settled = true;
          resolve(user.uid);
          return;
        }
        signInAnonymously(authInstance)
          .then((cred) => {
            if (settled) return;
            settled = true;
            resolve(cred.user.uid);
          })
          .catch(finishError);
      },
      (err) => {
        unsubscribe();
        finishError(err);
      },
    );
  });

  return authPromise;
}
