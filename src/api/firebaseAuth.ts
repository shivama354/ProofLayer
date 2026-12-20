import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import type { FirebaseClientConfig } from '../../shared/types';

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;

export function initFirebaseAuth(config: FirebaseClientConfig): Auth {
  if (!firebaseAuth) {
    firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(config);
    firebaseAuth = getAuth(firebaseApp);
  }
  return firebaseAuth;
}

export function subscribeFirebaseUser(
  config: FirebaseClientConfig,
  callback: (user: User | null) => void
): () => void {
  const auth = initFirebaseAuth(config);
  return onAuthStateChanged(auth, callback);
}

export async function getCurrentIdToken(): Promise<string | null> {
  if (!firebaseAuth?.currentUser) {
    return null;
  }
  return firebaseAuth.currentUser.getIdToken();
}

export async function signInEmail(
  config: FirebaseClientConfig,
  email: string,
  password: string
): Promise<User> {
  const auth = initFirebaseAuth(config);
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function signUpEmail(
  config: FirebaseClientConfig,
  email: string,
  password: string
): Promise<User> {
  const auth = initFirebaseAuth(config);
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function signInGoogle(config: FirebaseClientConfig): Promise<User> {
  const auth = initFirebaseAuth(config);
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  if (firebaseAuth) {
    await signOut(firebaseAuth);
  }
}
