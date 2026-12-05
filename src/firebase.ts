import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  deleteUser,
  getAuth,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface UserAccountProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  preferredLanguage: string;
  acceptedTerms: boolean;
  role?: string;
  isDeveloper?: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function sanitizeProfileStrings(input: {
  displayName: string;
  email: string;
  photoURL?: string;
  preferredLanguage: string;
}) {
  const displayName = (input.displayName || 'CutPulse Creator').trim().slice(0, 80) || 'CutPulse Creator';
  const email = (input.email || '').trim().slice(0, 254);
  const photoURL = (input.photoURL || '').trim().slice(0, 500);
  const preferredLanguage = (input.preferredLanguage || 'en').trim().slice(0, 20) || 'en';
  return { displayName, email, photoURL, preferredLanguage };
}

export async function signInWithGooglePopup(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function fetchUserProfile(uid: string): Promise<UserAccountProfile | null> {
  if (!VALID_ID_REGEX.test(uid)) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserAccountProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function ensureUserProfile(
  user: User,
  opts: {
    displayNameOverride?: string;
    preferredLanguage?: string;
    acceptedTerms?: boolean;
  } = {}
): Promise<UserAccountProfile> {
  const uid = user.uid;
  const path = `users/${uid}`;
  const existing = await fetchUserProfile(uid);

  const clean = sanitizeProfileStrings({
    displayName: opts.displayNameOverride || user.displayName || user.email?.split('@')[0] || 'CutPulse Creator',
    email: user.email || '',
    photoURL: user.photoURL || '',
    preferredLanguage: opts.preferredLanguage || existing?.preferredLanguage || 'en',
  });

  if (!existing) {
    const payload = {
      uid,
      displayName: clean.displayName,
      email: clean.email,
      ...(clean.photoURL ? { photoURL: clean.photoURL } : {}),
      preferredLanguage: clean.preferredLanguage,
      acceptedTerms: opts.acceptedTerms !== false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'users', uid), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return {
      uid,
      displayName: clean.displayName,
      email: clean.email,
      photoURL: clean.photoURL || undefined,
      preferredLanguage: clean.preferredLanguage,
      acceptedTerms: true,
    };
  }

  // Update only changed allowed account fields
  const updates: Record<string, unknown> = {
    displayName: opts.displayNameOverride ? clean.displayName : existing.displayName,
    email: clean.email || existing.email,
    preferredLanguage: opts.preferredLanguage || existing.preferredLanguage,
    updatedAt: serverTimestamp(),
  };
  if (clean.photoURL) {
    updates.photoURL = clean.photoURL;
  }

  try {
    await updateDoc(doc(db, 'users', uid), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return {
    ...existing,
    displayName: String(updates.displayName),
    email: String(updates.email),
    photoURL: (updates.photoURL as string | undefined) ?? existing.photoURL,
    preferredLanguage: String(updates.preferredLanguage),
  };
}

export async function updateAccountPreferences(
  uid: string,
  patch: { displayName?: string; preferredLanguage?: string }
): Promise<void> {
  const path = `users/${uid}`;
  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.displayName !== undefined) {
    const trimmed = patch.displayName.trim().slice(0, 80);
    if (trimmed.length >= 1) updates.displayName = trimmed;
  }
  if (patch.preferredLanguage !== undefined) {
    const lang = patch.preferredLanguage.trim().slice(0, 20);
    if (lang.length >= 2) updates.preferredLanguage = lang;
  }
  try {
    await updateDoc(doc(db, 'users', uid), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

/**
 * Google Play Compliant Account & Data Deletion:
 * 1. Deletes the user's Firestore profile document first.
 * 2. Deletes the Firebase Authentication user (re-authenticating via Google popup if required).
 * 3. Signs out cleanly.
 */
export async function deleteAccountAndProfile(): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('No signed-in account found to delete.');
  }

  const uid = currentUser.uid;
  const path = `users/${uid}`;

  // Step 1: Delete Firestore profile document first while user still has valid auth token
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  // Step 2: Delete Firebase Auth account (handle requires-recent-login cleanly)
  try {
    await deleteUser(currentUser);
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/requires-recent-login') {
      await reauthenticateWithPopup(currentUser, googleProvider);
      await deleteUser(currentUser);
    } else {
      throw err;
    }
  }

  // Step 3: Ensure clean signed-out state
  try {
    await signOut(auth);
  } catch {
    // Already signed out after deleteUser
  }
}
