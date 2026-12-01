import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';

export const CHAT_GCP_PROJECT_ID = 'gen-lang-client-0885183352';
export const CHAT_CONSOLE_CONFIG_URL = `https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${CHAT_GCP_PROJECT_ID}`;

// Named secondary Firebase app bound to the OAuth-provisioned Cloud project (gen-lang-client-0885183352)
// so primary Firestore/Cloud SQL auth on animated-bucksaw-sfx4d remains undisturbed.
const WORKSPACE_CHAT_FIREBASE_CONFIG = {
  projectId: CHAT_GCP_PROJECT_ID,
  appId: '1:523279345194:web:fed08366eef6ef3bdfc553',
  apiKey: 'AIzaSyAqirCQUzSByRJ5a98Jg6b2r8w7Z7gXUgA',
  authDomain: 'gen-lang-client-0885183352.firebaseapp.com',
  storageBucket: 'gen-lang-client-0885183352.firebasestorage.app',
  messagingSenderId: '523279345194',
};

const CHAT_APP_NAME = 'workspace-chat';

const chatApp = getApps().some((a) => a.name === CHAT_APP_NAME)
  ? getApp(CHAT_APP_NAME)
  : initializeApp(WORKSPACE_CHAT_FIREBASE_CONFIG, CHAT_APP_NAME);

export const chatAuth = getAuth(chatApp);

const chatProvider = new GoogleAuthProvider();
chatProvider.addScope('https://www.googleapis.com/auth/chat.spaces.readonly');
chatProvider.addScope('https://www.googleapis.com/auth/chat.spaces');
chatProvider.addScope('https://www.googleapis.com/auth/chat.spaces.create');
chatProvider.addScope('https://www.googleapis.com/auth/chat.messages.readonly');
chatProvider.addScope('https://www.googleapis.com/auth/chat.messages.create');
chatProvider.addScope('https://www.googleapis.com/auth/chat.messages');
chatProvider.addScope('https://www.googleapis.com/auth/chat.memberships.readonly');
chatProvider.setCustomParameters({ prompt: 'consent select_account' });

// Access token lives strictly in memory (never written to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export function getChatAccessToken(): string | null {
  return cachedAccessToken;
}

export function initChatAuth(callback: (user: FirebaseUser | null) => void) {
  return onAuthStateChanged(chatAuth, (user) => {
    if (!user) {
      cachedAccessToken = null;
    }
    callback(user);
  });
}

export async function signInGoogleChat(): Promise<{ user: FirebaseUser; hasToken: boolean }> {
  const result = await signInWithPopup(chatAuth, chatProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedAccessToken = credential?.accessToken ?? null;
  return { user: result.user, hasToken: Boolean(cachedAccessToken) };
}

export async function signOutGoogleChat(): Promise<void> {
  cachedAccessToken = null;
  await signOut(chatAuth);
}

export interface ChatSpace {
  name: string;
  displayName?: string;
  spaceType?: string;
  type?: string;
}

export interface ChatMessageItem {
  name: string;
  text?: string;
  createTime?: string;
  sender?: {
    displayName?: string;
    name?: string;
    type?: string;
  };
}

export class GoogleChatApiError extends Error {
  status: number;
  isAppNotConfigured: boolean;

  constructor(message: string, status: number, isAppNotConfigured = false) {
    super(message);
    this.status = status;
    this.isAppNotConfigured = isAppNotConfigured;
  }
}

async function chatFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  if (!cachedAccessToken) {
    throw new GoogleChatApiError(
      'Google Chat session token expired or missing. Please authorize Google Chat again.',
      401,
    );
  }

  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${cachedAccessToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const rawMsg =
      typeof data?.error?.message === 'string'
        ? data.error.message
        : `Google Chat API error (${res.status})`;

    if (res.status === 404 && /chat app not found|hangouts-chat/i.test(rawMsg)) {
      throw new GoogleChatApiError(
        'Google Chat app not found. Configure the Chat app (name, avatar URL, and description) in Google Cloud Console before listing or posting messages.',
        404,
        true,
      );
    }
    if (res.status === 401) {
      cachedAccessToken = null;
    }
    throw new GoogleChatApiError(rawMsg, res.status, false);
  }

  return data as T;
}

export async function listChatSpaces(): Promise<ChatSpace[]> {
  const data = await chatFetch<{ spaces?: ChatSpace[] }>(
    'https://chat.googleapis.com/v1/spaces?pageSize=25',
  );
  return data.spaces ?? [];
}

export async function listSpaceMessages(spaceName: string): Promise<ChatMessageItem[]> {
  const encodedSpace = spaceName
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const data = await chatFetch<{ messages?: ChatMessageItem[] }>(
    `https://chat.googleapis.com/v1/${encodedSpace}/messages?pageSize=25&orderBy=createTime%20desc`,
  );
  return data.messages ?? [];
}

export async function postChatMessage(spaceName: string, text: string): Promise<ChatMessageItem> {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new GoogleChatApiError('Message text cannot be empty.', 400);
  }
  const encodedSpace = spaceName
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return chatFetch<ChatMessageItem>(`https://chat.googleapis.com/v1/${encodedSpace}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text: cleanText }),
  });
}
