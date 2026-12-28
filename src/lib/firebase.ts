import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  collection,
  getDocs,
  getDocFromServer,
  writeBatch,
  onSnapshot,
  query,
  where,
  limit,
  runTransaction,
} from "firebase/firestore";
import { Product, User, Category, Order, OrderStatus, BannerSlide, AppNotification, UserRole, TelegramConfig, FacebookConfig, BusinessKoroSyncConfig } from "../types";
import { getProductShortCode, generateAlphanumericId, isAlphanumericProductId } from "../utils/productUrl";
import { normalizeProductColors, normalizeProductSizes } from "../utils/productVariants";
import { DEFAULT_FACEBOOK_CONFIG } from "../utils/facebook";
import firebaseAppletConfig from "../../firebase-applet-config.json";

// Web app's Firebase configuration loaded from provisioned firebase-applet-config.json
const firebaseConfig = {
  apiKey: firebaseAppletConfig.apiKey,
  authDomain: firebaseAppletConfig.authDomain,
  projectId: firebaseAppletConfig.projectId,
  storageBucket: firebaseAppletConfig.storageBucket,
  messagingSenderId: firebaseAppletConfig.messagingSenderId,
  appId: firebaseAppletConfig.appId,
  measurementId: firebaseAppletConfig.measurementId || "G-0VY2GNZYR9",
};

// Initialize Firebase App, Auth, Firestore with provisioned Database ID
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseAppletConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Returns HTTP Authorization header with the current user's Firebase ID token (when signed in).
 */
export async function getFirebaseAuthHeaders(
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extraHeaders };
  try {
    const user = auth.currentUser;
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
    }
  } catch {
    // ignore token fetch error; server will reject protected endpoints with 401
  }
  return headers;
}

/**
 * Recursively removes keys with `undefined` values from objects and arrays
 * because Cloud Firestore throws `Unsupported field value: undefined` on setDoc/batch.set.
 */
export function removeUndefinedValues<T>(value: T): T {
  if (value === undefined) return value;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => removeUndefinedValues(item)) as unknown as T;
  }
  const result: Record<string, any> = {};
  for (const [key, val] of Object.entries(value as Record<string, any>)) {
    if (val !== undefined) {
      result[key] = removeUndefinedValues(val);
    }
  }
  return result as T;
}

// ==========================================
// 1. Connection Ping & Health Check
// ==========================================
export const testFirestoreConnection = async (): Promise<{
  success: boolean;
  message: string;
  latency?: number;
  projectId: string;
}> => {
  const startTime = Date.now();
  try {
    const testDocRef = doc(db, '_health', 'ping');
    await setDoc(
      testDocRef,
      {
        lastPing: new Date().toISOString(),
        client: 'XEEROO-Applet',
      },
      { merge: true }
    );
    const latency = Date.now() - startTime;
    return {
      success: true,
      message: `Database connected successfully! Latency: ${latency}ms`,
      latency,
      projectId: firebaseConfig.projectId,
    };
  } catch (err: unknown) {
    const error = err as { message?: string; code?: string };
    console.warn("Firestore connection test ping warning:", error);
    return {
      success: false,
      message: error.message || 'Could not reach Firestore database.',
      projectId: firebaseConfig.projectId,
    };
  }
};

// ==========================================
// 2. Authentication & User Profile Sync
// ==========================================
export const sendFirebasePasswordReset = async (email: string): Promise<{ success: boolean; message: string }> => {
  try {
    await sendPasswordResetEmail(auth, email.trim());
    return {
      success: true,
      message: `Password reset email sent to ${email}. Please check your inbox and spam folder.`,
    };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    console.warn("Firebase password reset error:", error);
    if (error.code === 'auth/user-not-found') {
      return { success: false, message: 'No registered account found with this email in Firebase.' };
    } else if (error.code === 'auth/invalid-email') {
      return { success: false, message: 'Invalid email address provided.' };
    }
    return { success: false, message: error.message || 'Failed to send password reset email.' };
  }
};

export const signInFirebaseUser = async (email: string, pass: string) => {
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email.trim(), pass);
    return { success: true, user: userCredential.user };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    let friendlyMessage = 'Authentication failed. Please check your credentials.';
    if (
      error.code === 'auth/wrong-password' ||
      error.code === 'auth/invalid-credential' ||
      error.code === 'auth/invalid-login-credentials'
    ) {
      friendlyMessage = 'Incorrect password entered. Please check your credentials and try again.';
    } else if (error.code === 'auth/user-not-found') {
      friendlyMessage = 'No registered account found with this email.';
    } else if (error.code === 'auth/user-disabled') {
      friendlyMessage = 'This account has been disabled. Please contact customer support.';
    } else if (error.code === 'auth/too-many-requests') {
      friendlyMessage = 'Access to this account has been temporarily disabled due to many failed login attempts. Please reset your password or try again later.';
    } else if (error.code === 'auth/invalid-email') {
      friendlyMessage = 'Invalid email address format.';
    } else if (error.code === 'auth/operation-not-allowed') {
      friendlyMessage = 'Email/Password sign-in is disabled in Firebase Console. Please enable Email/Password under Authentication → Sign-in method, or use Continue with Google.';
    }
    return {
      success: false,
      code: error.code || 'auth/unknown',
      error: friendlyMessage,
    };
  }
};

export const registerFirebaseUser = async (email: string, pass: string) => {
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), pass);
    return { success: true, user: userCredential.user };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    return { success: false, code: error.code || 'auth/unknown', error: error.message || 'Registration failed' };
  }
};

export const signInWithGooglePopup = async () => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return { success: true, user: result.user };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    console.warn("Google Sign-In Popup notice:", error);
    return {
      success: false,
      code: error.code || 'unknown',
      error: error.message || 'Google authentication was not completed.',
    };
  }
};

// Fetch User Profile from Firestore
export const fetchFirestoreUserProfile = async (uid: string) => {
  try {
    const docRef = doc(db, 'users', uid);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      return docSnap.data();
    }
    return null;
  } catch (err) {
    console.warn('Firestore fetch user profile error:', err);
    return null;
  }
};

// Compute canonical phone digit candidates (BD 01XXXXXXXXX & raw digits)
const getPhoneLookupCandidates = (rawPhone: string): string[] => {
  const digits = (rawPhone || '').replace(/[^0-9]/g, '');
  if (digits.length < 8) return [];
  const candidates = new Set<string>([digits]);
  if (digits.startsWith('880') && digits.length === 13) {
    candidates.add(digits.slice(2)); // 01XXXXXXXXX
  } else if (digits.startsWith('01') && digits.length === 11) {
    candidates.add(`88${digits}`); // 8801XXXXXXXXX
  } else if (digits.length === 10 && digits.startsWith('1')) {
    candidates.add(`0${digits}`);
    candidates.add(`880${digits}`);
  }
  return Array.from(candidates);
};

// Compute deterministic SHA-256 hex digest for phone_auth_lookup (zero enumeration)
export const computePhoneLookupKey = async (normalizedDigits: string): Promise<string | null> => {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const data = new TextEncoder().encode(`phone:${normalizedDigits}`);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
};

// Sync zero-PII phone->email lookup doc (requires signed-in owner or admin)
export const syncPhoneAuthLookup = async (
  userId: string,
  email: string,
  phone?: string
): Promise<boolean> => {
  try {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !phone) return false;
    const candidates = getPhoneLookupCandidates(phone);
    if (candidates.length === 0) return false;
    const primary = candidates.find(c => c.startsWith('01') && c.length === 11) || candidates[0];
    const lookupKey = await computePhoneLookupKey(primary);
    if (!lookupKey) return false;
    await setDoc(doc(db, 'auth_lookup', lookupKey), {
      lookupKey,
      email: cleanEmail,
      userId,
      updatedAt: new Date().toISOString(),
    });
    return true;
  } catch (err) {
    console.warn('syncPhoneAuthLookup warning:', err);
    return false;
  }
};

// Resolve email address from phone number via getDoc on SHA-256 keyed auth_lookup (never lists users)
export const resolveEmailByPhoneLookup = async (rawPhone: string): Promise<string | null> => {
  try {
    const candidates = getPhoneLookupCandidates(rawPhone);
    for (const candidate of candidates) {
      const lookupKey = await computePhoneLookupKey(candidate);
      if (!lookupKey) continue;
      const snap = await getDoc(doc(db, 'auth_lookup', lookupKey));
      if (snap.exists()) {
        const data = snap.data();
        if (data && typeof data.email === 'string' && data.email.includes('@')) {
          return data.email.trim().toLowerCase();
        }
      }
    }
    return null;
  } catch (err) {
    console.warn('resolveEmailByPhoneLookup warning:', err);
    return null;
  }
};

// Fetch authenticated user's own profile AFTER Firebase Auth succeeds (checks UID, legacy prefixes, and email)
export const fetchFirestoreUserForSignedInAuth = async (
  uid: string,
  email?: string | null
): Promise<User | null> => {
  const cleanEmail = (email || '').trim().toLowerCase();
  const mapDocToUser = (id: string, data: Record<string, any>): User => ({
    id,
    email: data.email || cleanEmail,
    role: normalizeUserRole(data.role, data.isAdmin),
    fullName: data.fullName || 'User',
    gender: (data.gender as any) || 'male',
    phone: data.phone || '',
    avatarUrl: data.avatarUrl || '',
    createdAt: data.createdAt || new Date().toISOString(),
    approvalStatus: data.approvalStatus || 'approved',
    isBanned: Boolean(data.isBanned),
    isVerified: data.isVerified ?? true,
    address: data.address || undefined,
    hasLegacyPassword: Boolean(data.password),
  } as User & { hasLegacyPassword?: boolean });

  // 1. Check direct UID doc IDs
  const candidateIds = [uid, `usr-fb-${uid}`, `usr-g-${uid}`];
  for (const candId of candidateIds) {
    try {
      const snap = await getDoc(doc(db, 'users', candId));
      if (snap.exists()) {
        return mapDocToUser(snap.id, snap.data());
      }
    } catch {
      // continue to next candidate
    }
  }

  // 2. Check 'users' by matching email (finds legacy usr-cust-* / usr-admin-* docs)
  if (cleanEmail && cleanEmail.includes('@')) {
    try {
      const q = query(collection(db, 'users'), where('email', '==', cleanEmail), limit(5));
      const snap = await getDocs(q);
      if (!snap.empty) {
        // Prefer admin/moderator record if duplicate legacy records share an email
        const docs = snap.docs
          .map(d => ({ id: d.id, data: d.data() }))
          .filter(d => d.data.email !== 'admin@xeeroo.com' && d.data.email !== 'staff@xeeroo.com');
        if (docs.length > 0) {
          docs.sort((a, b) => {
            const rank = (r: string) => (r === 'admin' ? 0 : r === 'moderator' ? 1 : 2);
            return rank(normalizeUserRole(a.data.role, a.data.isAdmin)) - rank(normalizeUserRole(b.data.role, b.data.isAdmin));
          });
          return mapDocToUser(docs[0].id, docs[0].data);
        }
      }
    } catch (err) {
      console.warn('fetchFirestoreUserForSignedInAuth email query warning:', err);
    }

    // 3. Fallback: check 'customers' collection by email
    try {
      const qCust = query(collection(db, 'customers'), where('email', '==', cleanEmail), limit(1));
      const snapCust = await getDocs(qCust);
      if (!snapCust.empty) {
        const d = snapCust.docs[0];
        return mapDocToUser(d.id, d.data());
      }
    } catch {
      // ignore
    }
  }

  return null;
};

// Best-effort removal of legacy plaintext password field on a user's Firestore doc
export const stripLegacyFirestorePassword = async (userId: string): Promise<void> => {
  try {
    await updateDoc(doc(db, 'users', userId), {
      password: deleteField(),
      updatedAt: new Date().toISOString(),
    });
  } catch {
    // non-fatal
  }
};

// Save User/Customer to Firestore (both `users` and `customers` collections for full compatibility).
// NEVER writes plaintext `password` to Firestore — removes legacy plaintext field with deleteField().
export const saveFirestoreCustomer = async (user: User): Promise<boolean> => {
  try {
    const cleanEmail = (user.email || '').trim().toLowerCase();
    const userPayload: Record<string, any> = removeUndefinedValues({
      id: user.id,
      email: cleanEmail,
      fullName: user.fullName,
      role: user.role,
      gender: user.gender || 'male',
      phone: user.phone || '',
      approvalStatus: user.approvalStatus || 'approved',
      isVerified: user.isVerified ?? true,
      isBanned: user.isBanned ?? false,
      avatarUrl: user.avatarUrl || '',
      createdAt: user.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...(user.passwordHash ? { passwordHash: user.passwordHash } : {}),
      address: user.address || {
        fullName: user.fullName,
        street: '',
        city: '',
        state: '',
        postalCode: '',
        country: 'Bangladesh',
        phone: user.phone || '',
      },
    });
    // Explicitly strip any legacy plaintext `password` field on merge so rules `!('password' in data)` passes
    userPayload.password = deleteField();

    // Save to 'users' collection
    await setDoc(doc(db, 'users', user.id), userPayload, { merge: true });

    // If customer, also save to 'customers' collection table
    if (user.role === 'customer') {
      await setDoc(doc(db, 'customers', user.id), userPayload, { merge: true });
    }

    // Keep zero-PII phone lookup index updated when signed in
    if (auth.currentUser && user.phone) {
      syncPhoneAuthLookup(user.id, cleanEmail, user.phone).catch(() => {});
    }

    return true;
  } catch (err) {
    console.warn('Firestore save customer error:', err);
    return false;
  }
};

export const saveFirestoreUserProfile = async (uid: string, data: Record<string, any>) => {
  try {
    const docRef = doc(db, 'users', uid);
    await setDoc(docRef, data, { merge: true });
    return true;
  } catch (err) {
    console.warn('Firestore save user profile error:', err);
    return false;
  }
};

// Sync user role across any doc matching user ID or email
export const updateFirestoreUserRoleByEmailAndId = async (
  userId: string,
  email: string,
  newRole: string,
  approvalStatus: string = 'approved'
): Promise<boolean> => {
  try {
    // 1. Direct update to doc by userId
    const userDocRef = doc(db, 'users', userId);
    await setDoc(userDocRef, { role: newRole, approvalStatus }, { merge: true });

    // 2. Query any documents matching the email in users collection
    if (email && email.includes('@')) {
      const q = query(collection(db, 'users'), where('email', '==', email.toLowerCase().trim()));
      const snap = await getDocs(q);
      snap.forEach(async (d) => {
        await setDoc(doc(db, 'users', d.id), { role: newRole, approvalStatus }, { merge: true });
      });
    }
    return true;
  } catch (err) {
    console.warn('Firestore update role error:', err);
    return false;
  }
};

export const normalizeUserRole = (rawRole: any, isAdminField?: boolean): UserRole => {
  if (isAdminField === true) return 'admin';
  const r = (rawRole || '').toString().toLowerCase().trim();
  if (r === 'admin' || r === 'administrator' || r === 'owner') return 'admin';
  if (r === 'moderator' || r === 'staff' || r === 'manager') return 'moderator';
  return 'customer';
};

// Fetch all users / customers from Firestore
export const fetchFirestoreUsers = async (): Promise<User[]> => {
  try {
    const colRef = collection(db, 'users');
    const snapshot = await getDocs(colRef);
    const users: User[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data();
      if (data && (data.email || data.phone)) {
        // Discard legacy mock admin/staff if present
        if (
          data.email === 'admin@xeeroo.com' ||
          data.email === 'staff@xeeroo.com' ||
          docSnap.id === 'usr-admin-master' ||
          docSnap.id === 'usr-mod-staff'
        ) {
          return;
        }

        users.push({
          id: data.id || docSnap.id,
          email: data.email || '',
          role: normalizeUserRole(data.role, data.isAdmin),
          fullName: data.fullName || 'User',
          gender: (data.gender as any) || 'male',
          phone: data.phone || '',
          avatarUrl: data.avatarUrl || '',
          createdAt: data.createdAt || new Date().toISOString(),
          approvalStatus: data.approvalStatus || 'approved',
          isBanned: data.isBanned || false,
          isVerified: data.isVerified ?? true,
          address: data.address || undefined,
        });
      }
    });
    return users;
  } catch (err: any) {
    if (err?.code !== 'permission-denied') {
      console.warn('Firestore fetch users error:', err);
    }
    return [];
  }
};

// Fetch a single user by email, phone, or id directly from Firestore
export const fetchFirestoreUserByIdentifier = async (identifier: string): Promise<User | null> => {
  try {
    const clean = identifier.trim().toLowerCase();
    const cleanDigits = identifier.replace(/[^0-9]/g, '');

    // 1. Direct get by Document ID in 'users'
    try {
      const directDoc = await getDoc(doc(db, 'users', identifier.trim()));
      if (directDoc.exists()) {
        const data = directDoc.data();
        if (data && data.email !== 'admin@xeeroo.com' && data.email !== 'staff@xeeroo.com') {
          return {
            id: directDoc.id,
            email: data.email || '',
            role: normalizeUserRole(data.role, data.isAdmin),
            fullName: data.fullName || 'User',
            gender: (data.gender as any) || 'male',
            phone: data.phone || '',
            password: data.password || undefined,
            passwordHash: data.passwordHash || undefined,
            avatarUrl: data.avatarUrl || '',
            createdAt: data.createdAt || new Date().toISOString(),
            approvalStatus: data.approvalStatus || 'approved',
            isBanned: Boolean(data.isBanned),
            isVerified: data.isVerified ?? true,
            address: data.address || undefined,
          };
        }
      }
    } catch {
      // ignore
    }

    // 2. Query 'users' by email
    if (clean.includes('@')) {
      const qEmail = query(collection(db, 'users'), where('email', '==', clean));
      const snap = await getDocs(qEmail);
      if (!snap.empty) {
        const d = snap.docs[0];
        const data = d.data();
        if (data.email !== 'admin@xeeroo.com' && data.email !== 'staff@xeeroo.com') {
          return {
            id: d.id,
            email: data.email || clean,
            role: normalizeUserRole(data.role, data.isAdmin),
            fullName: data.fullName || 'User',
            gender: (data.gender as any) || 'male',
            phone: data.phone || '',
            password: data.password || undefined,
            passwordHash: data.passwordHash || undefined,
            avatarUrl: data.avatarUrl || '',
            createdAt: data.createdAt || new Date().toISOString(),
            approvalStatus: data.approvalStatus || 'approved',
            isBanned: Boolean(data.isBanned),
            isVerified: data.isVerified ?? true,
            address: data.address || undefined,
          };
        }
      }
    }

    // 3. Query 'users' by phone digits
    if (cleanDigits.length >= 8) {
      const snapAll = await getDocs(collection(db, 'users'));
      for (const d of snapAll.docs) {
        const data = d.data();
        const pDigits = (data.phone || '').replace(/[^0-9]/g, '');
        if (pDigits && (pDigits === cleanDigits || pDigits.endsWith(cleanDigits) || cleanDigits.endsWith(pDigits))) {
          if (data.email !== 'admin@xeeroo.com' && data.email !== 'staff@xeeroo.com') {
            return {
              id: d.id,
              email: data.email || '',
              role: normalizeUserRole(data.role, data.isAdmin),
              fullName: data.fullName || 'User',
              gender: (data.gender as any) || 'male',
              phone: data.phone || '',
              password: data.password || undefined,
              passwordHash: data.passwordHash || undefined,
              avatarUrl: data.avatarUrl || '',
              createdAt: data.createdAt || new Date().toISOString(),
              approvalStatus: data.approvalStatus || 'approved',
              isBanned: Boolean(data.isBanned),
              isVerified: data.isVerified ?? true,
              address: data.address || undefined,
            };
          }
        }
      }
    }

    // 4. Fallback: check 'customers' collection
    if (clean.includes('@')) {
      const qCust = query(collection(db, 'customers'), where('email', '==', clean));
      const snapCust = await getDocs(qCust);
      if (!snapCust.empty) {
        const d = snapCust.docs[0];
        const data = d.data();
        return {
          id: d.id,
          email: data.email || clean,
          role: normalizeUserRole(data.role, data.isAdmin),
          fullName: data.fullName || 'Customer',
          gender: (data.gender as any) || 'male',
          phone: data.phone || '',
          password: data.password || undefined,
          passwordHash: data.passwordHash || undefined,
          avatarUrl: data.avatarUrl || '',
          createdAt: data.createdAt || new Date().toISOString(),
          approvalStatus: data.approvalStatus || 'approved',
          isBanned: Boolean(data.isBanned),
          isVerified: data.isVerified ?? true,
          address: data.address || undefined,
        };
      }
    }

    return null;
  } catch (err) {
    console.warn('fetchFirestoreUserByIdentifier error:', err);
    return null;
  }
};

// ==========================================
// 3. Products CRUD & Firestore Persistence
// ==========================================
export const saveFirestoreProduct = async (product: Product): Promise<boolean> => {
  try {
    const prodRef = doc(db, 'products', product.id);
    const resolvedShortCode = isAlphanumericProductId(product.shortCode)
      ? product.shortCode!.trim()
      : getProductShortCode(product);

    const cleanPayload: Record<string, any> = {
      id: product.id,
      title: product.title || product.name || 'Product',
      name: product.name || product.title || 'Product',
      slug: product.slug,
      shortCode: resolvedShortCode,
      description: product.description || '',
      price: Number(product.price),
      sellingPrice: (product.sellingPrice !== undefined && product.sellingPrice !== null)
        ? Number(product.sellingPrice)
        : ((product.originalPrice !== undefined && product.originalPrice !== null) ? Number(product.originalPrice) : undefined),
      currentPrice: (product.currentPrice !== undefined && product.currentPrice !== null)
        ? Number(product.currentPrice)
        : Number(product.price),
      originalPrice: (product.sellingPrice !== undefined && product.sellingPrice !== null)
        ? Number(product.sellingPrice)
        : ((product.originalPrice !== undefined && product.originalPrice !== null) ? Number(product.originalPrice) : undefined),
      stockQuantity: Number(product.stockQuantity),
      soldCount: Number(product.soldCount) || 0,
      sku: product.sku || '',
      categoryId: product.categoryId || '',
      images: (Array.isArray(product.images) && product.images.length > 0)
        ? product.images.filter(Boolean)
        : ((product as any).imageUrl ? [(product as any).imageUrl] : ((product as any).image ? [(product as any).image] : [])),
      isPublished: Boolean(product.isPublished),
      createdAt: product.createdAt || new Date().toISOString(),
      updatedAt: product.updatedAt || new Date().toISOString(),
      updatedBy: product.updatedBy || 'admin',
      rating: Number(product.rating) || 0,
      reviewsCount: Number(product.reviewsCount) || 0,
      reviews: Array.isArray(product.reviews) ? product.reviews : [],
      brand: product.brand || 'XEEROO',
      features: product.features || [],
      requireFullPayment: Boolean(product.requireFullPayment),
    };
    if (Array.isArray(product.colors)) cleanPayload.colors = normalizeProductColors(product.colors);
    if (Array.isArray(product.sizes)) cleanPayload.sizes = normalizeProductSizes(product.sizes);
    if (product.suggestedPrice !== undefined) cleanPayload.suggestedPrice = Number(product.suggestedPrice);
    if (product.inStock !== undefined) cleanPayload.inStock = Boolean(product.inStock);
    if (product.variants !== undefined) cleanPayload.variants = product.variants;
    if (product.facebookPostId) cleanPayload.facebookPostId = product.facebookPostId;
    if (product.facebookPostUrl) cleanPayload.facebookPostUrl = product.facebookPostUrl;
    if (product.facebookPostedAt) cleanPayload.facebookPostedAt = product.facebookPostedAt;
    if (product.businessKoroId) cleanPayload.businessKoroId = product.businessKoroId;
    if (product.externalSource) cleanPayload.externalSource = product.externalSource;
    if (product.stockSyncedAt) cleanPayload.stockSyncedAt = product.stockSyncedAt;
    if (product.stockSyncMatchBy) cleanPayload.stockSyncMatchBy = product.stockSyncMatchBy;
    if (product.priority !== undefined && product.priority !== null && Number(product.priority) > 0) {
      cleanPayload.priority = Number(product.priority);
    } else {
      cleanPayload.priority = null;
    }

    await setDoc(prodRef, removeUndefinedValues(cleanPayload), { merge: true });
    return true;
  } catch (err) {
    console.warn('Firestore save product error:', err);
    return false;
  }
};

export const deleteFirestoreProduct = async (productId: string): Promise<boolean> => {
  try {
    const prodRef = doc(db, 'products', productId);
    await deleteDoc(prodRef);
    return true;
  } catch (err) {
    console.warn('Firestore delete product error:', err);
    return false;
  }
};

/**
 * Fisher-Yates array shuffle utility to randomize product listing order on every fetch/reload
 */
export const shuffleArray = <T>(array: T[]): T[] => {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

/**
 * Sorts products so that items with an explicit 'priority' rank (1, 2, 3...)
 * strictly stay at the top in ascending order across page refreshes.
 * Non-priority / unranked products below the top ranked items are randomized/shuffled on each refresh.
 */
export const sortProductsWithPriorityAndShuffle = (products: Product[]): Product[] => {
  const prioritized: Product[] = [];
  const unranked: Product[] = [];

  for (const prod of products) {
    if (prod.priority !== undefined && prod.priority !== null && Number(prod.priority) > 0) {
      prioritized.push(prod);
    } else {
      unranked.push(prod);
    }
  }

  // Sort ranked items in ascending priority: 1, 2, 3...
  prioritized.sort((a, b) => Number(a.priority) - Number(b.priority));

  // Randomize unranked products below the top priority items
  const randomizedUnranked = shuffleArray(unranked);

  return [...prioritized, ...randomizedUnranked];
};

/**
 * Real-time real-world subscription to Products in Firestore.
 * Automatically synchronizes across all browsers and users!
 */
export const subscribeToFirestoreProducts = (
  onProductsUpdate: (products: Product[]) => void,
  onError?: (err: Error) => void
) => {
  const colRef = collection(db, 'products');
  let isFirstLoad = true;
  const initialOrderMap = new Map<string, number>();

  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: Product[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if (data && (data.title || data.name)) {
          const prodTitle = String(data.title || data.name || 'Product');
          const reviewsList = Array.isArray(data.reviews) ? data.reviews : [];
          const calculatedRating = reviewsList.length > 0
            ? Number((reviewsList.reduce((acc: number, r: any) => acc + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1))
            : 0;

          const sellingPrice = (data.sellingPrice !== undefined && data.sellingPrice !== null)
            ? Number(data.sellingPrice)
            : ((data.originalPrice !== undefined && data.originalPrice !== null) ? Number(data.originalPrice) : undefined);
          const currentPrice = (data.currentPrice !== undefined && data.currentPrice !== null)
            ? Number(data.currentPrice)
            : (Number(data.price) || 0);

          const resolvedId = data.id || docSnap.id;
          const resolvedSlug = data.slug || prodTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const resolvedShortCode = isAlphanumericProductId(data.shortCode)
            ? String(data.shortCode).trim()
            : getProductShortCode({ id: resolvedId, slug: resolvedSlug });

          list.push({
            id: resolvedId,
            title: prodTitle,
            name: String(data.name || prodTitle),
            slug: resolvedSlug,
            shortCode: resolvedShortCode,
            description: data.description || '',
            price: currentPrice,
            sellingPrice,
            currentPrice,
            originalPrice: sellingPrice,
            stockQuantity: Number(data.stockQuantity) || 0,
            soldCount: Number(data.soldCount) || 0,
            sku: data.sku || '',
            categoryId: data.categoryId || 'cat-audio',
            images: Array.isArray(data.images) ? data.images : [],
            isPublished: data.isPublished !== false,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || new Date().toISOString(),
            updatedBy: data.updatedBy || 'admin',
            rating: calculatedRating,
            reviewsCount: reviewsList.length || Number(data.reviewsCount) || 0,
            reviews: reviewsList,
            brand: data.brand || 'XEEROO',
            features: Array.isArray(data.features) ? data.features : [],
            priority: (data.priority !== undefined && data.priority !== null && Number(data.priority) > 0) ? Number(data.priority) : undefined,
            suggestedPrice: data.suggestedPrice !== undefined ? Number(data.suggestedPrice) : undefined,
            inStock: data.inStock !== undefined ? Boolean(data.inStock) : undefined,
            variants: Array.isArray(data.variants) ? data.variants : undefined,
            colors: Array.isArray(data.colors) ? normalizeProductColors(data.colors) : undefined,
            sizes: Array.isArray(data.sizes) ? normalizeProductSizes(data.sizes) : undefined,
            requireFullPayment: Boolean(data.requireFullPayment),
            facebookPostId: data.facebookPostId || undefined,
            facebookPostUrl: data.facebookPostUrl || undefined,
            facebookPostedAt: data.facebookPostedAt || undefined,
            businessKoroId: data.businessKoroId || undefined,
            externalSource: data.externalSource === 'businesskoro' ? 'businesskoro' : undefined,
            stockSyncedAt: data.stockSyncedAt || undefined,
            stockSyncMatchBy:
              data.stockSyncMatchBy === 'id' ||
              data.stockSyncMatchBy === 'sku' ||
              data.stockSyncMatchBy === 'title'
                ? data.stockSyncMatchBy
                : undefined,
          });
        }
      });

      if (isFirstLoad) {
        // Arrange with priority rank 1, 2, 3... at top and randomize unranked products below
        isFirstLoad = false;
        const arrangedList = sortProductsWithPriorityAndShuffle(list);
        arrangedList.forEach((prod, idx) => {
          initialOrderMap.set(prod.id, idx);
        });
        onProductsUpdate(arrangedList);
      } else {
        // Real-time updates during active session:
        // Priority items remain strictly sorted 1, 2, 3... at top; unranked items preserve session order
        const sortedList = [...list].sort((a, b) => {
          const aPrio = a.priority !== undefined && a.priority !== null && Number(a.priority) > 0;
          const bPrio = b.priority !== undefined && b.priority !== null && Number(b.priority) > 0;

          if (aPrio && bPrio) {
            return Number(a.priority) - Number(b.priority);
          }
          if (aPrio && !bPrio) return -1;
          if (!aPrio && bPrio) return 1;

          const posA = initialOrderMap.has(a.id) ? initialOrderMap.get(a.id)! : 999999;
          const posB = initialOrderMap.has(b.id) ? initialOrderMap.get(b.id)! : 999999;
          return posA - posB;
        });
        onProductsUpdate(sortedList);
      }
    },
    (err) => {
      console.warn('Firestore onSnapshot products error:', err);
      onError?.(err);
    }
  );
};

export const fetchFirestoreProducts = async (): Promise<Product[]> => {
  try {
    const colRef = collection(db, 'products');
    const snapshot = await getDocs(colRef);
    const list: Product[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data();
      if (data && (data.title || data.name)) {
        const prodTitle = String(data.title || data.name || 'Product');
        const reviewsList = Array.isArray(data.reviews) ? data.reviews : [];
        const calculatedRating = reviewsList.length > 0
          ? Number((reviewsList.reduce((acc: number, r: any) => acc + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1))
          : 0;

        const sellingPrice = (data.sellingPrice !== undefined && data.sellingPrice !== null)
          ? Number(data.sellingPrice)
          : ((data.originalPrice !== undefined && data.originalPrice !== null) ? Number(data.originalPrice) : undefined);
        const currentPrice = (data.currentPrice !== undefined && data.currentPrice !== null)
          ? Number(data.currentPrice)
          : (Number(data.price) || 0);

        const resolvedId = data.id || docSnap.id;
        const resolvedSlug = data.slug || prodTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const resolvedShortCode = isAlphanumericProductId(data.shortCode)
          ? String(data.shortCode).trim()
          : getProductShortCode({ id: resolvedId, slug: resolvedSlug });

        list.push({
          id: resolvedId,
          title: prodTitle,
          name: String(data.name || prodTitle),
          slug: resolvedSlug,
          shortCode: resolvedShortCode,
          description: data.description || '',
          price: currentPrice,
          sellingPrice,
          currentPrice,
          originalPrice: sellingPrice,
          stockQuantity: Number(data.stockQuantity) || 0,
          soldCount: Number(data.soldCount) || 0,
          sku: data.sku || '',
          categoryId: data.categoryId || 'cat-audio',
          images: Array.isArray(data.images) ? data.images : [],
          isPublished: data.isPublished !== false,
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || new Date().toISOString(),
          updatedBy: data.updatedBy || 'admin',
          rating: calculatedRating,
          reviewsCount: reviewsList.length || Number(data.reviewsCount) || 0,
          reviews: reviewsList,
          brand: data.brand || 'XEEROO',
          features: Array.isArray(data.features) ? data.features : [],
          priority: (data.priority !== undefined && data.priority !== null && Number(data.priority) > 0) ? Number(data.priority) : undefined,
          suggestedPrice: data.suggestedPrice !== undefined ? Number(data.suggestedPrice) : undefined,
          inStock: data.inStock !== undefined ? Boolean(data.inStock) : undefined,
          variants: Array.isArray(data.variants) ? data.variants : undefined,
          colors: Array.isArray(data.colors) ? normalizeProductColors(data.colors) : undefined,
          sizes: Array.isArray(data.sizes) ? normalizeProductSizes(data.sizes) : undefined,
          requireFullPayment: Boolean(data.requireFullPayment),
          facebookPostId: data.facebookPostId || undefined,
          facebookPostUrl: data.facebookPostUrl || undefined,
          facebookPostedAt: data.facebookPostedAt || undefined,
          businessKoroId: data.businessKoroId || undefined,
          externalSource: data.externalSource === 'businesskoro' ? 'businesskoro' : undefined,
          stockSyncedAt: data.stockSyncedAt || undefined,
          stockSyncMatchBy:
            data.stockSyncMatchBy === 'id' ||
            data.stockSyncMatchBy === 'sku' ||
            data.stockSyncMatchBy === 'title'
              ? data.stockSyncMatchBy
              : undefined,
        });
      }
    });
    // Priority ranked products at the top in ascending order (1, 2, 3...) and unranked shuffled below
    return sortProductsWithPriorityAndShuffle(list);
  } catch (err) {
    console.warn('Firestore fetch products error:', err);
    return [];
  }
};

/**
 * Direct on-demand product lookup by shortCode, id, or slug in Firestore.
 * Ensures direct links or browser refreshes on a product details page still load
 * cleanly even before the full catalog stream settles.
 */
export const fetchFirestoreProductByIdentifier = async (identifier: string): Promise<Product | null> => {
  const clean = (identifier || '').trim();
  if (!clean) return null;

  const mapDocToProduct = (docId: string, data: Record<string, any>): Product => {
    const prodTitle = String(data.title || data.name || 'Product');
    const reviewsList = Array.isArray(data.reviews) ? data.reviews : [];
    const calculatedRating = reviewsList.length > 0
      ? Number((reviewsList.reduce((acc: number, r: any) => acc + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1))
      : 0;
    const sellingPrice = (data.sellingPrice !== undefined && data.sellingPrice !== null)
      ? Number(data.sellingPrice)
      : ((data.originalPrice !== undefined && data.originalPrice !== null) ? Number(data.originalPrice) : undefined);
    const currentPrice = (data.currentPrice !== undefined && data.currentPrice !== null)
      ? Number(data.currentPrice)
      : (Number(data.price) || 0);
    const resolvedId = data.id || docId;
    const resolvedSlug = data.slug || prodTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const resolvedShortCode = isAlphanumericProductId(data.shortCode)
      ? String(data.shortCode).trim()
      : getProductShortCode({ id: resolvedId, slug: resolvedSlug });

    return {
      id: resolvedId,
      title: prodTitle,
      name: String(data.name || prodTitle),
      slug: resolvedSlug,
      shortCode: resolvedShortCode,
      description: data.description || '',
      price: currentPrice,
      sellingPrice,
      currentPrice,
      originalPrice: sellingPrice,
      stockQuantity: Number(data.stockQuantity) || 0,
      soldCount: Number(data.soldCount) || 0,
      sku: data.sku || '',
      categoryId: data.categoryId || 'cat-audio',
      images: Array.isArray(data.images) ? data.images : [],
      isPublished: data.isPublished !== false,
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: data.updatedAt || new Date().toISOString(),
      updatedBy: data.updatedBy || 'admin',
      rating: calculatedRating,
      reviewsCount: reviewsList.length || Number(data.reviewsCount) || 0,
      reviews: reviewsList,
      brand: data.brand || 'XEEROO',
      features: Array.isArray(data.features) ? data.features : [],
      priority: (data.priority !== undefined && data.priority !== null && Number(data.priority) > 0) ? Number(data.priority) : undefined,
      suggestedPrice: data.suggestedPrice !== undefined ? Number(data.suggestedPrice) : undefined,
      inStock: data.inStock !== undefined ? Boolean(data.inStock) : undefined,
      variants: Array.isArray(data.variants) ? data.variants : undefined,
      colors: Array.isArray(data.colors) ? normalizeProductColors(data.colors) : undefined,
      sizes: Array.isArray(data.sizes) ? normalizeProductSizes(data.sizes) : undefined,
      requireFullPayment: Boolean(data.requireFullPayment),
      businessKoroId: data.businessKoroId || undefined,
      externalSource: data.externalSource === 'businesskoro' ? 'businesskoro' : undefined,
      stockSyncedAt: data.stockSyncedAt || undefined,
      stockSyncMatchBy:
        data.stockSyncMatchBy === 'id' ||
        data.stockSyncMatchBy === 'sku' ||
        data.stockSyncMatchBy === 'title'
          ? data.stockSyncMatchBy
          : undefined,
    };
  };

  try {
    // 1. Direct document ID lookup
    const directSnap = await getDoc(doc(db, 'products', clean));
    if (directSnap.exists()) {
      const data = directSnap.data();
      if (data && (data.title || data.name)) {
        return mapDocToProduct(directSnap.id, data);
      }
    }

    // 2. Query by shortCode
    const qShort = query(collection(db, 'products'), where('shortCode', '==', clean), limit(1));
    const snapShort = await getDocs(qShort);
    if (!snapShort.empty) {
      const d = snapShort.docs[0];
      return mapDocToProduct(d.id, d.data());
    }

    // 3. Query by slug
    const qSlug = query(collection(db, 'products'), where('slug', '==', clean), limit(1));
    const snapSlug = await getDocs(qSlug);
    if (!snapSlug.empty) {
      const d = snapSlug.docs[0];
      return mapDocToProduct(d.id, d.data());
    }

    return null;
  } catch (err) {
    console.warn('fetchFirestoreProductByIdentifier error:', err);
    return null;
  }
};

/**
 * Migration Utility:
 * Retroactively assigns and persists a 15-20 digit random alphanumeric ID
 * for all previously uploaded products in Firestore that are missing one.
 */
export const migrateFirestoreProductsToAlphanumericIds = async (): Promise<{
  totalChecked: number;
  migratedCount: number;
}> => {
  try {
    const colRef = collection(db, 'products');
    const snapshot = await getDocs(colRef);
    let migratedCount = 0;
    const batchUpdates: Promise<void>[] = [];

    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      const currentShortCode = typeof data.shortCode === 'string' ? data.shortCode.trim() : '';

      if (!isAlphanumericProductId(currentShortCode)) {
        const newAlphanumericId = generateAlphanumericId(18);
        migratedCount++;
        const docRef = doc(db, 'products', docSnap.id);
        batchUpdates.push(
          updateDoc(docRef, {
            shortCode: newAlphanumericId,
            updatedAt: new Date().toISOString(),
          }).catch(err => {
            console.warn(`Failed to update product ${docSnap.id} with alphanumeric ID:`, err);
          })
        );
      }
    }

    if (batchUpdates.length > 0) {
      await Promise.all(batchUpdates);
      console.log(`[Firestore Migration] Successfully migrated ${migratedCount} products to 15-20 digit alphanumeric IDs.`);
    }

    return {
      totalChecked: snapshot.docs.length,
      migratedCount,
    };
  } catch (err) {
    console.warn('[Firestore Migration Error]:', err);
    return {
      totalChecked: 0,
      migratedCount: 0,
    };
  }
};

/**
 * Optimized Firestore query to fetch related products from the exact same category
 */
export const fetchRelatedCategoryProducts = async (
  categoryId: string,
  excludeProductId?: string,
  maxCount = 8
): Promise<Product[]> => {
  try {
    const q = query(
      collection(db, 'products'),
      where('categoryId', '==', categoryId),
      where('isPublished', '==', true),
      limit(maxCount + 1)
    );
    const snap = await getDocs(q);
    const list: Product[] = [];
    snap.forEach(docSnap => {
      const data = docSnap.data();
      const pid = data.id || docSnap.id;
      if (pid !== excludeProductId) {
        const reviewsList = Array.isArray(data.reviews) ? data.reviews : [];
        const calculatedRating = reviewsList.length > 0
          ? Number((reviewsList.reduce((acc: number, r: any) => acc + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1))
          : 0;

        const sellingPrice = (data.sellingPrice !== undefined && data.sellingPrice !== null)
          ? Number(data.sellingPrice)
          : ((data.originalPrice !== undefined && data.originalPrice !== null) ? Number(data.originalPrice) : undefined);
        const currentPrice = (data.currentPrice !== undefined && data.currentPrice !== null)
          ? Number(data.currentPrice)
          : (Number(data.price) || 0);

        const resolvedSlug = data.slug || String(data.title || 'product').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const resolvedShortCode = isAlphanumericProductId(data.shortCode)
          ? String(data.shortCode).trim()
          : getProductShortCode({ id: pid, slug: resolvedSlug });

        list.push({
          id: pid,
          title: String(data.title || data.name || 'Product'),
          name: String(data.name || data.title || 'Product'),
          slug: resolvedSlug,
          shortCode: resolvedShortCode,
          description: data.description || '',
          price: currentPrice,
          sellingPrice,
          currentPrice,
          originalPrice: sellingPrice,
          stockQuantity: Number(data.stockQuantity) || 0,
          soldCount: Number(data.soldCount) || 0,
          sku: data.sku || '',
          categoryId: data.categoryId || categoryId,
          images: Array.isArray(data.images) ? data.images : [],
          isPublished: true,
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || new Date().toISOString(),
          rating: calculatedRating,
          reviewsCount: reviewsList.length || Number(data.reviewsCount) || 0,
          brand: data.brand || 'XEEROO',
          priority: (data.priority !== undefined && data.priority !== null && Number(data.priority) > 0) ? Number(data.priority) : undefined,
          colors: Array.isArray(data.colors) ? normalizeProductColors(data.colors) : undefined,
          sizes: Array.isArray(data.sizes) ? normalizeProductSizes(data.sizes) : undefined,
          requireFullPayment: Boolean(data.requireFullPayment),
        });
      }
    });

    return sortProductsWithPriorityAndShuffle(list).slice(0, maxCount);
  } catch (err) {
    console.warn('fetchRelatedCategoryProducts error:', err);
    return [];
  }
};

// ==========================================
// 4. Categories CRUD & Firestore Persistence
// ==========================================
export const sortCategoriesByOrder = (cats: Category[]): Category[] => {
  return [...cats].sort((a, b) => {
    const orderA = typeof a.sortOrder === 'number' && !isNaN(a.sortOrder) ? a.sortOrder : Infinity;
    const orderB = typeof b.sortOrder === 'number' && !isNaN(b.sortOrder) ? b.sortOrder : Infinity;
    if (orderA !== orderB) return orderA - orderB;
    return a.name.localeCompare(b.name);
  });
};

export const saveFirestoreCategory = async (category: Category): Promise<boolean> => {
  try {
    const catRef = doc(db, 'categories', category.id);
    await setDoc(catRef, {
      id: category.id,
      name: category.name,
      slug: category.slug,
      description: category.description || '',
      sortOrder: typeof category.sortOrder === 'number' && !isNaN(category.sortOrder) ? category.sortOrder : null,
    }, { merge: true });
    return true;
  } catch (err) {
    console.warn('Firestore save category error:', err);
    return false;
  }
};

export const deleteFirestoreCategory = async (categoryId: string): Promise<boolean> => {
  try {
    const catRef = doc(db, 'categories', categoryId);
    await deleteDoc(catRef);
    return true;
  } catch (err) {
    console.warn('Firestore delete category error:', err);
    return false;
  }
};

export const fetchFirestoreCategories = async (): Promise<Category[]> => {
  try {
    const colRef = collection(db, 'categories');
    const snapshot = await getDocs(colRef);
    const list: Category[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data();
      if (data && data.name) {
        list.push({
          id: data.id || docSnap.id,
          name: data.name,
          slug: data.slug || data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          description: data.description || '',
          sortOrder: typeof data.sortOrder === 'number' && !isNaN(data.sortOrder) ? data.sortOrder : undefined,
        });
      }
    });
    if (list.length > 0 && !list.some(c => c.id === 'all')) {
      list.push({
        id: 'all',
        name: 'All Categories',
        slug: 'all',
        description: 'Complete store catalog featuring all product departments and collections.',
        sortOrder: 1,
      });
    }
    return sortCategoriesByOrder(list);
  } catch (err) {
    console.warn('Firestore fetch categories error:', err);
    return [];
  }
};

// ==========================================
// 5. Orders CRUD & Firestore Persistence
// ==========================================
export const saveFirestoreOrder = async (order: Order): Promise<boolean> => {
  try {
    const orderRef = doc(db, 'orders', order.id);
    // Explicitly guarantee uniform 'pending' status when missing or unrecognized regardless of user role
    const validStatuses: OrderStatus[] = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
    const rawStatus = (order.status || 'pending').toLowerCase().trim() as OrderStatus;
    const normalizedStatus: OrderStatus = validStatuses.includes(rawStatus) ? rawStatus : 'pending';

    const cleanOrderPayload = removeUndefinedValues({
      id: order.id,
      userId: order.userId || 'guest',
      userEmail: (order.userEmail || '').trim().toLowerCase(),
      isGuest: Boolean(order.isGuest || order.userId === 'guest'),
      status: normalizedStatus,
      totalAmount: Number(order.totalAmount) || 0,
      subtotalAmount: order.subtotalAmount !== undefined ? Number(order.subtotalAmount) : null,
      deliveryCharge: order.deliveryCharge !== undefined ? Number(order.deliveryCharge) : null,
      discountAmount: order.discountAmount !== undefined ? Number(order.discountAmount) : null,
      shippingAddress: order.shippingAddress,
      items: Array.isArray(order.items) ? order.items : [],
      paymentMethod: order.paymentMethod || 'cod',
      ...(order.paymentDetails ? { paymentDetails: order.paymentDetails } : {}),
      createdAt: order.createdAt || new Date().toISOString(),
      updatedAt: order.updatedAt || new Date().toISOString(),
    });

    await setDoc(orderRef, cleanOrderPayload, { merge: true });
    return true;
  } catch (err) {
    console.warn('Firestore save order error:', err);
    return false;
  }
};

export const fetchFirestoreOrders = async (): Promise<Order[]> => {
  try {
    const colRef = collection(db, 'orders');
    const snapshot = await getDocs(colRef);
    const list: Order[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data();
      if (data && (data.id || docSnap.id)) {
        const rawStatus = (data.status || 'pending').toLowerCase().trim();
        const validStatuses: OrderStatus[] = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
        const normalizedStatus: OrderStatus = validStatuses.includes(rawStatus as OrderStatus)
          ? (rawStatus as OrderStatus)
          : 'pending';

        list.push({
          id: data.id || docSnap.id,
          userId: data.userId || 'guest',
          userEmail: (data.userEmail || '').trim().toLowerCase(),
          isGuest: Boolean(data.isGuest || data.userId === 'guest'),
          status: normalizedStatus,
          totalAmount: Number(data.totalAmount) || 0,
          subtotalAmount: data.subtotalAmount !== undefined ? Number(data.subtotalAmount) : undefined,
          deliveryCharge: data.deliveryCharge !== undefined ? Number(data.deliveryCharge) : undefined,
          discountAmount: data.discountAmount !== undefined ? Number(data.discountAmount) : undefined,
          shippingAddress: data.shippingAddress || {
            fullName: 'Customer',
            street: '',
            city: '',
            state: '',
            postalCode: '',
            country: 'Bangladesh',
            phone: '',
          },
          items: Array.isArray(data.items) ? data.items : [],
          paymentMethod: data.paymentMethod || 'cod',
          paymentDetails: data.paymentDetails || undefined,
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || new Date().toISOString(),
        });
      }
    });
    // Sort newest order first
    list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return list;
  } catch (err) {
    console.warn('Firestore fetch orders error:', err);
    return [];
  }
};

export const fetchFirestorePendingOrders = async (): Promise<Order[]> => {
  try {
    const all = await fetchFirestoreOrders();
    return all.filter(o => (o.status || 'pending').toLowerCase().trim() === 'pending');
  } catch (err) {
    console.warn('Firestore fetch pending orders error:', err);
    return [];
  }
};

export const subscribeToFirestoreOrders = (
  onOrdersUpdate: (orders: Order[]) => void,
  onError?: (err: Error) => void
) => {
  const colRef = collection(db, 'orders');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: Order[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if (data && (data.id || docSnap.id)) {
          const rawStatus = (data.status || 'pending').toLowerCase().trim();
          const validStatuses: OrderStatus[] = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
          const normalizedStatus: OrderStatus = validStatuses.includes(rawStatus as OrderStatus)
            ? (rawStatus as OrderStatus)
            : 'pending';

          list.push({
            id: data.id || docSnap.id,
            userId: data.userId || 'guest',
            userEmail: (data.userEmail || '').trim().toLowerCase(),
            isGuest: Boolean(data.isGuest || data.userId === 'guest'),
            status: normalizedStatus,
            totalAmount: Number(data.totalAmount) || 0,
            subtotalAmount: data.subtotalAmount !== undefined ? Number(data.subtotalAmount) : undefined,
            deliveryCharge: data.deliveryCharge !== undefined ? Number(data.deliveryCharge) : undefined,
            discountAmount: data.discountAmount !== undefined ? Number(data.discountAmount) : undefined,
            shippingAddress: data.shippingAddress || {
              fullName: 'Customer',
              street: '',
              city: '',
              state: '',
              postalCode: '',
              country: 'Bangladesh',
              phone: '',
            },
            items: Array.isArray(data.items) ? data.items : [],
            paymentMethod: data.paymentMethod || 'cod',
            paymentDetails: data.paymentDetails || undefined,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || new Date().toISOString(),
          });
        }
      });
      // Sort newest order first
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onOrdersUpdate(list);
    },
    (err) => {
      console.warn('Firestore onSnapshot orders error:', err);
      onError?.(err);
    }
  );
};

export const subscribeToFirestoreUsers = (
  onUsersUpdate: (users: User[]) => void,
  onError?: (err: Error) => void
) => {
  const colRef = collection(db, 'users');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: User[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if (data && (data.email || data.phone)) {
          // Discard legacy mock admin/staff if present
          if (
            data.email === 'admin@xeeroo.com' ||
            data.email === 'staff@xeeroo.com' ||
            docSnap.id === 'usr-admin-master' ||
            docSnap.id === 'usr-mod-staff'
          ) {
            return;
          }

          list.push({
            id: data.id || docSnap.id,
            email: data.email || '',
            role: normalizeUserRole(data.role, data.isAdmin),
            fullName: data.fullName || 'User',
            gender: (data.gender as any) || 'male',
            phone: data.phone || '',
            avatarUrl: data.avatarUrl || '',
            createdAt: data.createdAt || new Date().toISOString(),
            approvalStatus: data.approvalStatus || 'approved',
            isBanned: data.isBanned || false,
            isVerified: data.isVerified ?? true,
            address: data.address || undefined,
          });
        }
      });
      onUsersUpdate(list);
    },
    (err: any) => {
      if (err?.code !== 'permission-denied') {
        console.warn('Firestore onSnapshot users error:', err);
      }
      onError?.(err);
    }
  );
};

// ==========================================
// 6. Master Sync & Seed Utility
// Seeds / syncs all products, categories, users/customers, and orders to Firestore
// ==========================================
export const syncAllDataToFirestore = async (
  products: Product[],
  categories: Category[],
  users: User[],
  orders: Order[],
  onProgress?: (msg: string) => void
): Promise<{ success: boolean; counts: { products: number; categories: number; users: number; orders: number }; message: string }> => {
  try {
    onProgress?.('Initializing batch write to Firestore...');
    const batch = writeBatch(db);

    // 1. Sync Categories
    onProgress?.(`Syncing ${categories.length} categories to 'categories' collection...`);
    for (const cat of categories) {
      const ref = doc(db, 'categories', cat.id);
      batch.set(ref, {
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        description: cat.description || '',
        sortOrder: typeof cat.sortOrder === 'number' && !isNaN(cat.sortOrder) ? cat.sortOrder : null,
      }, { merge: true });
    }

    // 2. Sync Products
    onProgress?.(`Syncing ${products.length} products to 'products' collection...`);
    for (const prod of products) {
      const ref = doc(db, 'products', prod.id);
      const prodShortCode = isAlphanumericProductId(prod.shortCode)
        ? prod.shortCode!.trim()
        : getProductShortCode(prod);

      batch.set(ref, removeUndefinedValues({
        id: prod.id,
        title: prod.title,
        slug: prod.slug,
        shortCode: prodShortCode,
        description: prod.description || '',
        price: Number(prod.price),
        sellingPrice: (prod.sellingPrice !== undefined && prod.sellingPrice !== null)
          ? Number(prod.sellingPrice)
          : ((prod.originalPrice !== undefined && prod.originalPrice !== null) ? Number(prod.originalPrice) : undefined),
        currentPrice: (prod.currentPrice !== undefined && prod.currentPrice !== null)
          ? Number(prod.currentPrice)
          : Number(prod.price),
        originalPrice: (prod.sellingPrice !== undefined && prod.sellingPrice !== null)
          ? Number(prod.sellingPrice)
          : ((prod.originalPrice !== undefined && prod.originalPrice !== null) ? Number(prod.originalPrice) : undefined),
        priority: (prod.priority !== undefined && prod.priority !== null && Number(prod.priority) > 0) ? Number(prod.priority) : null,
        stockQuantity: Number(prod.stockQuantity),
        sku: prod.sku || '',
        categoryId: prod.categoryId || '',
        images: Array.isArray(prod.images) ? prod.images : [],
        isPublished: Boolean(prod.isPublished),
        createdAt: prod.createdAt || new Date().toISOString(),
        updatedAt: prod.updatedAt || new Date().toISOString(),
        updatedBy: prod.updatedBy || 'admin',
        rating: prod.rating || 0,
        reviewsCount: prod.reviewsCount || 0,
        brand: prod.brand || 'XEEROO',
        features: prod.features || [],
        requireFullPayment: Boolean(prod.requireFullPayment),
        ...(Array.isArray(prod.colors) ? { colors: normalizeProductColors(prod.colors) } : {}),
        ...(Array.isArray(prod.sizes) ? { sizes: normalizeProductSizes(prod.sizes) } : {}),
      }), { merge: true });
    }

    // 3. Sync Users & Customers
    onProgress?.(`Syncing ${users.length} users and customer accounts to 'users' and 'customers' collections...`);
    for (const u of users) {
      const refUsers = doc(db, 'users', u.id);
      const userPayload = removeUndefinedValues({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        phone: u.phone || '',
        approvalStatus: u.approvalStatus || 'approved',
        isVerified: u.isVerified ?? true,
        isBanned: u.isBanned ?? false,
        avatarUrl: u.avatarUrl || '',
        createdAt: u.createdAt || new Date().toISOString(),
        address: u.address || {
          fullName: u.fullName,
          street: '',
          city: '',
          state: '',
          postalCode: '',
          country: 'Bangladesh',
          phone: u.phone || '',
        },
      });
      batch.set(refUsers, userPayload, { merge: true });

      if (u.role === 'customer') {
        const refCust = doc(db, 'customers', u.id);
        batch.set(refCust, userPayload, { merge: true });
      }
    }

    // 4. Sync Orders
    onProgress?.(`Syncing ${orders.length} orders to 'orders' collection...`);
    for (const ord of orders) {
      const ref = doc(db, 'orders', ord.id);
      batch.set(ref, removeUndefinedValues({
        id: ord.id,
        userId: ord.userId || 'guest',
        userEmail: (ord.userEmail || '').trim().toLowerCase(),
        isGuest: Boolean(ord.isGuest || ord.userId === 'guest'),
        status: ord.status || 'pending',
        totalAmount: Number(ord.totalAmount) || 0,
        subtotalAmount: ord.subtotalAmount !== undefined ? Number(ord.subtotalAmount) : null,
        deliveryCharge: ord.deliveryCharge !== undefined ? Number(ord.deliveryCharge) : null,
        discountAmount: ord.discountAmount !== undefined ? Number(ord.discountAmount) : null,
        shippingAddress: ord.shippingAddress,
        items: Array.isArray(ord.items) ? ord.items : [],
        paymentMethod: ord.paymentMethod || 'cod',
        ...(ord.paymentDetails ? { paymentDetails: ord.paymentDetails } : {}),
        createdAt: ord.createdAt,
        updatedAt: ord.updatedAt,
      }), { merge: true });
    }

    // Commit batch
    onProgress?.('Committing all data to Cloud Firestore...');
    await batch.commit();

    return {
      success: true,
      counts: {
        products: products.length,
        categories: categories.length,
        users: users.length,
        orders: orders.length,
      },
      message: `Successfully synchronized all data to Firestore! (${products.length} products, ${users.length} users, ${categories.length} categories, ${orders.length} orders)`,
    };
  } catch (err: unknown) {
    const error = err as { message?: string };
    console.error('Firestore batch sync error:', err);
    return {
      success: false,
      counts: { products: 0, categories: 0, users: 0, orders: 0 },
      message: error.message || 'Failed to synchronize with Firestore.',
    };
  }
};

// ==========================================
// 8. Notifications Collection (Real-time Sync)
// ==========================================
export const saveFirestoreNotification = async (notification: AppNotification): Promise<boolean> => {
  try {
    const docRef = doc(db, 'notifications', notification.id);
    const cleanData: Record<string, any> = {
      id: notification.id,
      title: notification.title || '',
      message: notification.message || '',
      type: notification.type || 'system',
      isRead: Boolean(notification.isRead),
      createdAt: notification.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (notification.userId || notification.customerId) {
      cleanData.userId = notification.userId || notification.customerId;
      cleanData.customerId = notification.customerId || notification.userId;
    }
    if (notification.userEmail) cleanData.userEmail = notification.userEmail;
    if (notification.phone) cleanData.phone = notification.phone;
    if (notification.targetRole) cleanData.targetRole = notification.targetRole;
    if (notification.orderId) cleanData.orderId = notification.orderId;
    if (notification.orderStatus) cleanData.orderStatus = notification.orderStatus;
    if (notification.productId) cleanData.productId = notification.productId;
    if (notification.productTitle) cleanData.productTitle = notification.productTitle;
    if (notification.link) cleanData.link = notification.link;

    await setDoc(docRef, cleanData, { merge: true });
    return true;
  } catch (err) {
    console.warn('Failed to save notification to Firestore:', err);
    return false;
  }
};

export const subscribeToFirestoreNotifications = (
  onNotificationsUpdate: (notifications: AppNotification[]) => void,
  onError?: (err: unknown) => void
) => {
  const colRef = collection(db, 'notifications');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: AppNotification[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data && data.title) {
          const hasTarget = Boolean(data.userId || data.customerId || data.orderId);
          list.push({
            id: data.id || docSnap.id,
            userId: data.userId || data.customerId || '',
            customerId: data.customerId || data.userId || '',
            userEmail: data.userEmail || '',
            phone: data.phone || '',
            targetRole: data.targetRole || (hasTarget ? 'customer' : 'all'),
            type: data.type || 'system',
            title: data.title || '',
            message: data.message || '',
            orderId: data.orderId || '',
            orderStatus: data.orderStatus || '',
            productId: data.productId || '',
            productTitle: data.productTitle || '',
            isRead: Boolean(data.isRead),
            createdAt: data.createdAt || new Date().toISOString(),
            link: data.link || '',
          });
        }
      });
      // Sort newest first
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onNotificationsUpdate(list);
    },
    (err) => {
      console.warn('Firestore onSnapshot notifications error:', err);
      onError?.(err);
    }
  );
};

export const fetchFirestoreNotifications = async (): Promise<AppNotification[]> => {
  try {
    const colRef = collection(db, 'notifications');
    const snapshot = await getDocs(colRef);
    const list: AppNotification[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data && data.title) {
        list.push({
          id: data.id || docSnap.id,
          userId: data.userId || '',
          userEmail: data.userEmail || '',
          targetRole: data.targetRole || 'all',
          type: data.type || 'system',
          title: data.title || '',
          message: data.message || '',
          orderId: data.orderId || '',
          productId: data.productId || '',
          productTitle: data.productTitle || '',
          isRead: Boolean(data.isRead),
          createdAt: data.createdAt || new Date().toISOString(),
          link: data.link || '',
        });
      }
    });
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return list;
  } catch (err) {
    console.warn('Firestore fetch notifications error:', err);
    return [];
  }
};

export const updateFirestoreNotification = async (
  id: string,
  updates: Partial<AppNotification>
): Promise<boolean> => {
  try {
    const docRef = doc(db, 'notifications', id);
    await setDoc(docRef, updates, { merge: true });
    return true;
  } catch (err) {
    console.warn('Failed to update notification in Firestore:', err);
    return false;
  }
};

export const deleteFirestoreNotification = async (id: string): Promise<boolean> => {
  try {
    const docRef = doc(db, 'notifications', id);
    await deleteDoc(docRef);
    return true;
  } catch (err) {
    console.warn('Failed to delete notification in Firestore:', err);
    return false;
  }
};

// ==========================================
// 9. Store Settings (Telegram Bot Config, etc.)
// ==========================================
export const saveFirestoreTelegramConfig = async (config: TelegramConfig): Promise<boolean> => {
  try {
    const docRef = doc(db, 'settings', 'telegram');
    await setDoc(
      docRef,
      {
        botToken: config.botToken.trim(),
        chatId: config.chatId.trim(),
        enabled: Boolean(config.enabled),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Failed to save Telegram config to Firestore:', err);
    return false;
  }
};

export const fetchFirestoreTelegramConfig = async (): Promise<TelegramConfig | null> => {
  try {
    const docRef = doc(db, 'settings', 'telegram');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const d = snap.data();
      return {
        botToken: d.botToken || '',
        chatId: d.chatId || '',
        enabled: Boolean(d.enabled),
        updatedAt: d.updatedAt,
      };
    }
    return null;
  } catch (err) {
    console.warn('Failed to fetch Telegram config from Firestore:', err);
    return null;
  }
};

export const subscribeToFirestoreTelegramConfig = (
  onUpdate: (config: TelegramConfig) => void,
  onError?: (err: unknown) => void
) => {
  const docRef = doc(db, 'settings', 'telegram');
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        onUpdate({
          botToken: d.botToken || '',
          chatId: d.chatId || '',
          enabled: Boolean(d.enabled),
          updatedAt: d.updatedAt,
        });
      }
    },
    (err) => {
      console.warn('Firestore onSnapshot telegram settings error:', err);
      onError?.(err);
    }
  );
};

// ==========================================
// 10. Store Settings (Facebook Page Auto-Post Config)
// ==========================================
export const saveFirestoreFacebookConfig = async (config: FacebookConfig): Promise<boolean> => {
  try {
    const docRef = doc(db, 'settings', 'facebook');
    const resolvedCycleMode: 'continuous' | 'cooldown' | 'unposted_only' =
      config.autoPostCycleMode === 'cooldown' ||
      config.autoPostCycleMode === 'unposted_only' ||
      config.autoPostCycleMode === 'continuous'
        ? config.autoPostCycleMode
        : 'continuous';

    await setDoc(
      docRef,
      removeUndefinedValues({
        pageId: config.pageId.trim(),
        accessToken: config.accessToken.trim(),
        enabled: Boolean(config.enabled),
        autoPostOnAdd: Boolean(config.autoPostOnAdd),
        instantPostExplicitlySet: Boolean(config.instantPostExplicitlySet),
        autoPostInStock: config.autoPostInStock !== undefined ? Boolean(config.autoPostInStock) : true,
        autoPostIntervalMinutes:
          typeof config.autoPostIntervalMinutes === 'number' && config.autoPostIntervalMinutes >= 5
            ? config.autoPostIntervalMinutes
            : 60,
        autoPostCycleMode: resolvedCycleMode,
        onlyUnpostedProducts: resolvedCycleMode === 'unposted_only',
        repostCooldownDays:
          resolvedCycleMode === 'cooldown'
            ? typeof config.repostCooldownDays === 'number' && config.repostCooldownDays >= 1
              ? config.repostCooldownDays
              : 3
            : 0,
        ...(config.lastAutoRunAt !== undefined ? { lastAutoRunAt: config.lastAutoRunAt } : {}),
        ...(config.autoPostLockUntil !== undefined ? { autoPostLockUntil: config.autoPostLockUntil } : {}),
        ...(config.lastAutoPostedProductId !== undefined ? { lastAutoPostedProductId: config.lastAutoPostedProductId } : {}),
        ...(config.lastAutoPostedProductTitle !== undefined ? { lastAutoPostedProductTitle: config.lastAutoPostedProductTitle } : {}),
        customPrefix: (config.customPrefix || '').trim(),
        customHashtags:
          config.customHashtags !== undefined ? config.customHashtags.trim() : '#XEEROO',
        includePrice: config.includePrice !== false,
        includeLink: config.includeLink !== false,
        pageName: config.pageName || 'X E E R O O',
        pageLink: config.pageLink || `https://www.facebook.com/${config.pageId}`,
        websiteUrl: config.websiteUrl || 'https://ais-pre-jaojjujai65chcukwocmss-455970953521.asia-southeast1.run.app',
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Failed to save Facebook config to Firestore:', err);
    return false;
  }
};

const mapDocToFacebookConfig = (d: Record<string, any>): FacebookConfig => {
  const resolvedCycleMode: 'continuous' | 'cooldown' | 'unposted_only' =
    d.autoPostCycleMode === 'cooldown' ||
    d.autoPostCycleMode === 'unposted_only' ||
    d.autoPostCycleMode === 'continuous'
      ? d.autoPostCycleMode
      : 'continuous';

  const instantExplicit = Boolean(d.instantPostExplicitlySet);

  return {
    pageId: d.pageId || DEFAULT_FACEBOOK_CONFIG.pageId,
    accessToken: d.accessToken || DEFAULT_FACEBOOK_CONFIG.accessToken,
    enabled: d.enabled !== undefined ? Boolean(d.enabled) : true,
    instantPostExplicitlySet: instantExplicit,
    autoPostOnAdd: instantExplicit ? Boolean(d.autoPostOnAdd) : false,
    autoPostInStock: d.autoPostInStock !== undefined ? Boolean(d.autoPostInStock) : true,
    autoPostIntervalMinutes:
      typeof d.autoPostIntervalMinutes === 'number' && d.autoPostIntervalMinutes >= 5
        ? d.autoPostIntervalMinutes
        : 60,
    autoPostCycleMode: resolvedCycleMode,
    onlyUnpostedProducts: resolvedCycleMode === 'unposted_only',
    repostCooldownDays:
      resolvedCycleMode === 'cooldown'
        ? typeof d.repostCooldownDays === 'number' && d.repostCooldownDays >= 1
          ? d.repostCooldownDays
          : 3
        : 0,
    lastAutoRunAt: d.lastAutoRunAt || undefined,
    autoPostLockUntil: d.autoPostLockUntil || undefined,
    lastAutoPostedProductId: d.lastAutoPostedProductId || undefined,
    lastAutoPostedProductTitle: d.lastAutoPostedProductTitle || undefined,
    customPrefix:
      d.customPrefix === '🔥 NEW ARRIVAL AT XEEROO!' ? '' : String(d.customPrefix || ''),
    customHashtags:
      d.customHashtags === undefined
        ? '#XEEROO'
        : d.customHashtags === '#XEEROO #OnlineShopping #Bangladesh #EcommerceBD #Gadgets #Tech'
        ? '#XEEROO'
        : String(d.customHashtags || ''),
    includePrice: d.includePrice !== false,
    includeLink: d.includeLink !== false,
    pageName: d.pageName || 'X E E R O O',
    pageLink: d.pageLink || `https://www.facebook.com/${d.pageId || DEFAULT_FACEBOOK_CONFIG.pageId}`,
    websiteUrl: d.websiteUrl || DEFAULT_FACEBOOK_CONFIG.websiteUrl,
    updatedAt: d.updatedAt,
  };
};

export const fetchFirestoreFacebookConfig = async (): Promise<FacebookConfig | null> => {
  try {
    const docRef = doc(db, 'settings', 'facebook');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return mapDocToFacebookConfig(snap.data());
    }
    return null;
  } catch (err) {
    console.warn('Failed to fetch Facebook config from Firestore:', err);
    return null;
  }
};

export const subscribeToFirestoreFacebookConfig = (
  onUpdate: (config: FacebookConfig) => void,
  onError?: (err: unknown) => void
) => {
  const docRef = doc(db, 'settings', 'facebook');
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        onUpdate(mapDocToFacebookConfig(snap.data()));
      }
    },
    (err) => {
      console.warn('Firestore onSnapshot facebook settings error:', err);
      onError?.(err);
    }
  );
};

/**
 * Atomically claims the distributed auto-post execution slot via Firestore Transaction
 * so concurrent visitors/tabs/server workers never double-post the same product.
 */
export const claimFacebookAutoPostSlot = async (
  overrideIgnoreInterval: boolean = false
): Promise<{ acquired: boolean; config?: FacebookConfig }> => {
  try {
    const docRef = doc(db, 'settings', 'facebook');
    const nowMs = Date.now();
    const lockUntilIso = new Date(nowMs + 2 * 60 * 1000).toISOString();

    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      const rawData = snap.exists() ? snap.data() : {};
      const cfg = mapDocToFacebookConfig(rawData);

      if (!cfg.enabled || !cfg.pageId || !cfg.accessToken) {
        return { acquired: false };
      }

      if (!overrideIgnoreInterval && cfg.autoPostInStock === false) {
        return { acquired: false };
      }

      const lockUntilMs = cfg.autoPostLockUntil ? new Date(cfg.autoPostLockUntil).getTime() : 0;
      if (lockUntilMs > nowMs) {
        return { acquired: false };
      }

      if (!overrideIgnoreInterval) {
        const intervalMin =
          typeof cfg.autoPostIntervalMinutes === 'number' && cfg.autoPostIntervalMinutes >= 5
            ? cfg.autoPostIntervalMinutes
            : 60;
        const lastRunMs = cfg.lastAutoRunAt ? new Date(cfg.lastAutoRunAt).getTime() : 0;
        if (lastRunMs > 0 && nowMs - lastRunMs < intervalMin * 60 * 1000) {
          return { acquired: false };
        }
      }

      tx.set(
        docRef,
        {
          ...removeUndefinedValues(cfg),
          autoPostLockUntil: lockUntilIso,
          updatedAt: new Date(nowMs).toISOString(),
        },
        { merge: true }
      );

      return { acquired: true, config: { ...cfg, autoPostLockUntil: lockUntilIso } };
    });

    return result;
  } catch (err) {
    console.warn('claimFacebookAutoPostSlot notice:', err);
    return { acquired: false };
  }
};

/**
 * Persists Facebook post metadata to the product and updates the auto-post schedule timestamp.
 */
export const completeFacebookAutoPostSlot = async (
  productId: string,
  productTitle: string,
  success: boolean,
  postResult?: { postId?: string; postUrl?: string }
): Promise<void> => {
  const nowIso = new Date().toISOString();
  try {
    if (success && postResult?.postId) {
      await setDoc(
        doc(db, 'products', productId),
        {
          facebookPostId: postResult.postId,
          ...(postResult.postUrl ? { facebookPostUrl: postResult.postUrl } : {}),
          facebookPostedAt: nowIso,
        },
        { merge: true }
      );

      await setDoc(
        doc(db, 'settings', 'facebook'),
        {
          lastAutoRunAt: nowIso,
          autoPostLockUntil: '',
          lastAutoPostedProductId: productId,
          lastAutoPostedProductTitle: productTitle,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } else {
      // Back off for 5 minutes on API failure so visitors do not retry repeatedly
      const backoffIso = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      await setDoc(
        doc(db, 'settings', 'facebook'),
        {
          autoPostLockUntil: backoffIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }
  } catch (err) {
    console.warn('completeFacebookAutoPostSlot notice:', err);
  }
};

// ==========================================
// 11. Store Settings (Guest Checkout Toggle)
// ==========================================
export interface CheckoutSettings {
  guestCheckoutEnabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const saveFirestoreCheckoutSettings = async (
  guestCheckoutEnabled: boolean,
  updatedBy?: string
): Promise<boolean> => {
  try {
    const docRef = doc(db, 'settings', 'checkout');
    await setDoc(
      docRef,
      {
        guestCheckoutEnabled: Boolean(guestCheckoutEnabled),
        updatedAt: new Date().toISOString(),
        ...(updatedBy ? { updatedBy } : {}),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Failed to save checkout settings to Firestore:', err);
    return false;
  }
};

export const fetchFirestoreCheckoutSettings = async (): Promise<CheckoutSettings | null> => {
  try {
    const docRef = doc(db, 'settings', 'checkout');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const d = snap.data();
      return {
        guestCheckoutEnabled: d.guestCheckoutEnabled !== undefined ? Boolean(d.guestCheckoutEnabled) : true,
        updatedAt: d.updatedAt,
        updatedBy: d.updatedBy,
      };
    }
    return null;
  } catch (err) {
    console.warn('Failed to fetch checkout settings from Firestore:', err);
    return null;
  }
};

export const subscribeToFirestoreCheckoutSettings = (
  onUpdate: (settings: CheckoutSettings) => void,
  onError?: (err: unknown) => void
) => {
  const docRef = doc(db, 'settings', 'checkout');
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        onUpdate({
          guestCheckoutEnabled: d.guestCheckoutEnabled !== undefined ? Boolean(d.guestCheckoutEnabled) : true,
          updatedAt: d.updatedAt,
          updatedBy: d.updatedBy,
        });
      }
    },
    (err) => {
      console.warn('Firestore onSnapshot checkout settings error:', err);
      onError?.(err);
    }
  );
};

// ==========================================
// 12. BusinessKoro Auto Stock Sync Settings
// ==========================================
export const DEFAULT_BUSINESSKORO_SYNC_CONFIG: BusinessKoroSyncConfig = {
  autoStockSyncEnabled: true,
  syncIntervalMinutes: 30,
  restockDefaultQty: 20,
  matchByTitle: true,
};

const mapDocToBusinessKoroSyncConfig = (d: Record<string, any>): BusinessKoroSyncConfig => ({
  autoStockSyncEnabled:
    d.autoStockSyncEnabled !== undefined ? Boolean(d.autoStockSyncEnabled) : true,
  syncIntervalMinutes:
    typeof d.syncIntervalMinutes === 'number' && d.syncIntervalMinutes >= 15
      ? d.syncIntervalMinutes
      : 30,
  restockDefaultQty:
    typeof d.restockDefaultQty === 'number' && d.restockDefaultQty >= 1
      ? Math.round(d.restockDefaultQty)
      : 20,
  matchByTitle: d.matchByTitle !== undefined ? Boolean(d.matchByTitle) : true,
  lastSyncAt: d.lastSyncAt || undefined,
  lockUntil: d.lockUntil || undefined,
  lastMatchedCount: typeof d.lastMatchedCount === 'number' ? d.lastMatchedCount : undefined,
  lastUpdatedCount: typeof d.lastUpdatedCount === 'number' ? d.lastUpdatedCount : undefined,
  lastOutOfStockCount:
    typeof d.lastOutOfStockCount === 'number' ? d.lastOutOfStockCount : undefined,
  lastRestockedCount: typeof d.lastRestockedCount === 'number' ? d.lastRestockedCount : undefined,
  lastUnchangedCount: typeof d.lastUnchangedCount === 'number' ? d.lastUnchangedCount : undefined,
  lastError: d.lastError || undefined,
  updatedAt: d.updatedAt || undefined,
});

export const saveFirestoreBusinessKoroSyncConfig = async (
  config: Partial<{
    autoStockSyncEnabled: boolean;
    syncIntervalMinutes: number;
    restockDefaultQty: number;
    matchByTitle: boolean;
  }>
): Promise<boolean> => {
  try {
    const docRef = doc(db, 'settings', 'businesskoro');
    await setDoc(
      docRef,
      removeUndefinedValues({
        ...config,
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Failed to save BusinessKoro sync config to Firestore:', err);
    return false;
  }
};

export const fetchFirestoreBusinessKoroSyncConfig = async (): Promise<BusinessKoroSyncConfig> => {
  try {
    const docRef = doc(db, 'settings', 'businesskoro');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return mapDocToBusinessKoroSyncConfig(snap.data());
    }
    return { ...DEFAULT_BUSINESSKORO_SYNC_CONFIG };
  } catch (err) {
    console.warn('Failed to fetch BusinessKoro sync config from Firestore:', err);
    return { ...DEFAULT_BUSINESSKORO_SYNC_CONFIG };
  }
};

export const subscribeToFirestoreBusinessKoroSyncConfig = (
  onUpdate: (config: BusinessKoroSyncConfig) => void,
  onError?: (err: unknown) => void
) => {
  const docRef = doc(db, 'settings', 'businesskoro');
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        onUpdate(mapDocToBusinessKoroSyncConfig(snap.data()));
      } else {
        onUpdate({ ...DEFAULT_BUSINESSKORO_SYNC_CONFIG });
      }
    },
    (err) => {
      console.warn('Firestore onSnapshot businesskoro settings error:', err);
      onError?.(err);
    }
  );
};
