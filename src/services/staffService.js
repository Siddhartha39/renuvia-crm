import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, updateProfile, signOut } from 'firebase/auth';
import { collection, doc, query, where, getDocs, setDoc, serverTimestamp } from 'firebase/firestore';
import { db, firebaseConfig } from '../lib/firebase';
import { logAudit } from './auditService';

const USERS_COLLECTION = 'users';

/**
 * Fetches all active staff members from Firestore.
 */
export async function getActiveStaffList() {
  const snap = await getDocs(query(collection(db, USERS_COLLECTION), where('status', '==', 'active')));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((u) => u.status === 'active')
    .sort((a, b) => (a.displayName || a.email || '').localeCompare(b.displayName || b.email || ''));
}

/**
 * Creates a new active staff member in Firebase Auth (via a secondary app instance
 * so the current Admin stays signed in) and stores their profile in Firestore.
 */
export async function createStaffMemberAccount({ fullName, email, password, role = 'employee' }, adminUser) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = fullName.trim();

  if (!cleanName || cleanName.length < 2) {
    throw new Error('Staff full name is required (min 2 characters).');
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid work email address.');
  }
  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const secondaryAppName = 'RenuviaStaffCreator';
  const existingSecondary = getApps().find((a) => a.name === secondaryAppName);
  const secondaryApp = existingSecondary || initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  let cred;
  try {
    cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
    await updateProfile(cred.user, { displayName: cleanName });
  } finally {
    // Ensure secondary session never lingers
    try {
      await signOut(secondaryAuth);
    } catch (e) {
      // Ignore signOut cleanup errors
    }
  }

  const profileData = {
    uid: cred.user.uid,
    email: cleanEmail,
    displayName: cleanName,
    role: role === 'admin' ? 'admin' : 'employee',
    status: 'active',
    createdBy: adminUser?.email || 'Admin',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastLoginAt: null,
  };

  await setDoc(doc(db, USERS_COLLECTION, cred.user.uid), profileData, { merge: true });

  await logAudit({
    action: 'CREATE_STAFF_ACCOUNT',
    targetType: 'auth',
    targetId: cred.user.uid,
    targetName: cleanEmail,
    details: { displayName: cleanName, role: profileData.role, status: 'active' },
    user: adminUser,
  });

  return { id: cred.user.uid, ...profileData };
}
