import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {doc, getDoc, serverTimestamp, setDoc} from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  auth,
  db,
  emailToAdminId,
  googleProvider,
  handleFirestoreError,
  OperationType,
  OWNER_EMAIL,
} from '../firebase';

export type AuthModalTab = 'register' | 'login';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  authError: string | null;
  authModalOpen: boolean;
  authModalTab: AuthModalTab;
  welcomeName: string | null;
  dismissWelcome: () => void;
  openAuthModal: (tab?: AuthModalTab) => void;
  closeAuthModal: () => void;
  clearAuthError: () => void;
  registerWithEmail: (
    nickname: string,
    email: string,
    password: string,
  ) => Promise<User | null>;
  signInWithEmail: (email: string, password: string) => Promise<User | null>;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function translateFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code ?? '')
      : '';
  const msg = err instanceof Error ? err.message : '';

  if (code.includes('unauthorized-domain') || msg.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `Домен «${host || 'текущий сайт'}» ещё не добавлен в Firebase (Authentication → Settings → Authorized domains). Добавьте его в консоли Firebase для входа на этом адресе.`;
  }
  if (code.includes('operation-not-allowed') || msg.includes('operation-not-allowed')) {
    return 'Вход по email и паролю ещё не включён в настройках Firebase (Authentication → Sign-in method → Email/Password). Войдите через Google или включите провайдер в консоли Firebase.';
  }
  if (code.includes('email-already-in-use')) {
    return 'Этот email уже зарегистрирован. Переключитесь на вкладку «Вход».';
  }
  if (code.includes('invalid-email')) {
    return 'Укажите корректный адрес электронной почты.';
  }
  if (code.includes('weak-password')) {
    return 'Пароль слишком простой — минимум 6 символов.';
  }
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found')
  ) {
    return 'Неверный email или пароль.';
  }
  if (code.includes('account-exists-with-different-credential')) {
    return 'Аккаунт с этим email уже зарегистрирован другим способом входа.';
  }
  if (code.includes('too-many-requests')) {
    return 'Слишком много попыток входа. Попробуйте немного позже.';
  }
  if (code.includes('network-request-failed')) {
    return 'Ошибка сети. Проверьте подключение к интернету и попробуйте снова.';
  }
  if (code.includes('popup-blocked')) {
    return 'Браузер заблокировал всплывающее окно Google. Разрешите всплывающие окна или используйте вход по email и паролю.';
  }
  if (code.includes('operation-not-supported-in-this-environment')) {
    return 'В этом встроенном браузере вход через Google ограничен. Откройте ссылку в обычном браузере (Chrome/Safari) или войдите по email и паролю.';
  }
  if (code.includes('popup-closed-by-user') || msg.includes('popup-closed-by-user')) {
    return 'Вход через Google отменён.';
  }
  return 'Не удалось выполнить авторизацию. Проверьте данные и попробуйте снова.';
}

async function syncUserProfile(
  firebaseUser: User,
  overrideDisplayName?: string,
): Promise<void> {
  const userPath = `users/${firebaseUser.uid}`;
  const userRef = doc(db, 'users', firebaseUser.uid);
  const displayName = (
    overrideDisplayName?.trim() ||
    firebaseUser.displayName ||
    firebaseUser.email?.split('@')[0] ||
    'Пользователь'
  ).slice(0, 100);
  const photoURL = firebaseUser.photoURL ? firebaseUser.photoURL.slice(0, 500) : undefined;

  try {
    const existingSnap = await getDoc(userRef);
    if (!existingSnap.exists()) {
      await setDoc(userRef, {
        uid: firebaseUser.uid,
        displayName,
        ...(photoURL ? {photoURL} : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        userRef,
        {
          displayName,
          ...(photoURL ? {photoURL} : {}),
          updatedAt: serverTimestamp(),
        },
        {merge: true},
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export function AuthProvider({children}: {children: ReactNode}) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('register');
  const [welcomeName, setWelcomeName] = useState<string | null>(null);

  useEffect(() => {
    if (!welcomeName) return;
    const t = window.setTimeout(() => setWelcomeName(null), 3200);
    return () => window.clearTimeout(t);
  }, [welcomeName]);

  const dismissWelcome = useCallback(() => {
    setWelcomeName(null);
  }, []);

  const resolveRole = useCallback(async (currentUser: User | null) => {
    if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
      setIsOwner(false);
      setIsAdmin(false);
      return;
    }

    const emailLower = currentUser.email.trim().toLowerCase();
    if (emailLower === OWNER_EMAIL) {
      setIsOwner(true);
      setIsAdmin(true);
      return;
    }

    setIsOwner(false);
    const adminDocId = emailToAdminId(emailLower);
    try {
      const adminSnap = await getDoc(doc(db, 'admins', adminDocId));
      setIsAdmin(adminSnap.exists());
    } catch {
      setIsAdmin(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        await syncUserProfile(result.user);
        await resolveRole(result.user);
        if (!active) return;
        setAuthModalOpen(false);
        const name =
          result.user.displayName || result.user.email?.split('@')[0] || 'Пользователь';
        setWelcomeName(name);
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(translateFirebaseAuthError(err));
      });

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      await resolveRole(nextUser);
      if (active) {
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [resolveRole]);

  const openAuthModal = useCallback((tab: AuthModalTab = 'register') => {
    setAuthError(null);
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthError(null);
    setAuthModalOpen(false);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const registerWithEmail = useCallback(
    async (nickname: string, email: string, password: string) => {
      const cleanNickname = nickname.trim();
      const cleanEmail = email.trim();
      if (cleanNickname.length < 2 || cleanNickname.length > 40) {
        setAuthError('Никнейм должен содержать от 2 до 40 символов.');
        return null;
      }
      if (!cleanEmail) {
        setAuthError('Укажите корректный email.');
        return null;
      }
      if (password.length < 6) {
        setAuthError('Пароль должен содержать минимум 6 символов.');
        return null;
      }

      setAuthBusy(true);
      setAuthError(null);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (cred.user) {
          await updateProfile(cred.user, {displayName: cleanNickname});
          await cred.user.reload().catch(() => undefined);
          await syncUserProfile(cred.user, cleanNickname);
          await resolveRole(cred.user);
          setUser(auth.currentUser ?? cred.user);
          setAuthModalOpen(false);
          setWelcomeName(cleanNickname);
        }
        return cred.user ?? null;
      } catch (err) {
        setAuthError(translateFirebaseAuthError(err));
        return null;
      } finally {
        setAuthBusy(false);
      }
    },
    [resolveRole],
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim();
      if (!cleanEmail || !password) {
        setAuthError('Введите email и пароль.');
        return null;
      }

      setAuthBusy(true);
      setAuthError(null);
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        if (cred.user) {
          await syncUserProfile(cred.user);
          await resolveRole(cred.user);
          setAuthModalOpen(false);
          const name =
            cred.user.displayName || cred.user.email?.split('@')[0] || 'Пользователь';
          setWelcomeName(name);
        }
        return cred.user ?? null;
      } catch (err) {
        setAuthError(translateFirebaseAuthError(err));
        return null;
      } finally {
        setAuthBusy(false);
      }
    },
    [resolveRole],
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        await syncUserProfile(result.user);
        await resolveRole(result.user);
        setAuthModalOpen(false);
        const name =
          result.user.displayName || result.user.email?.split('@')[0] || 'Пользователь';
        setWelcomeName(name);
      }
      return result.user ?? null;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as {code?: unknown}).code ?? '')
          : '';
      const shouldFallbackToRedirect =
        !isEmbeddedIframe() &&
        (code.includes('popup-blocked') ||
          code.includes('operation-not-supported-in-this-environment') ||
          code.includes('web-storage-unsupported'));

      if (shouldFallbackToRedirect) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return null;
        } catch (redirectErr) {
          setAuthError(translateFirebaseAuthError(redirectErr));
          return null;
        }
      }

      setAuthError(translateFirebaseAuthError(err));
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, [resolveRole]);

  const signOutUser = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOut(auth);
      setIsOwner(false);
      setIsAdmin(false);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      authReady,
      authBusy,
      isOwner,
      isAdmin,
      authError,
      authModalOpen,
      authModalTab,
      welcomeName,
      dismissWelcome,
      openAuthModal,
      closeAuthModal,
      clearAuthError,
      registerWithEmail,
      signInWithEmail,
      signInWithGoogle,
      signOutUser,
    }),
    [
      user,
      authReady,
      authBusy,
      isOwner,
      isAdmin,
      authError,
      authModalOpen,
      authModalTab,
      welcomeName,
      dismissWelcome,
      openAuthModal,
      closeAuthModal,
      clearAuthError,
      registerWithEmail,
      signInWithEmail,
      signInWithGoogle,
      signOutUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
