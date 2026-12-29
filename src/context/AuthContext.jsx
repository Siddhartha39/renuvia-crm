import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { setAccessScope } from '../lib/accessScope';
import { logAudit } from '../services/auditService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let stopProfile;
    const stopAuth = onAuthStateChanged(auth, account => {
      stopProfile?.();
      setAccessScope();
      setUser(account);
      setUserProfile(null);
      setLoading(Boolean(account));
      if (!account) return;

      const ref = doc(db, 'users', account.uid);
      const fail = () => {
        setAccessScope();
        setUserProfile(null);
        setLoading(false);
      };
      // Only a server-confirmed profile can open the workspace.
      const timeout = setTimeout(fail, 12000);
      const unsubscribe = onSnapshot(ref, { includeMetadataChanges: true }, snap => {
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        clearTimeout(timeout);
        const profile = snap.data();
        if (!profile || profile.email?.toLowerCase() !== account.email?.toLowerCase()) {
          fail();
          return;
        }
        setAccessScope({
          email: profile.status === 'active' ? account.email : null,
          isAdmin: profile.status === 'active' && profile.role === 'admin',
        });
        setUserProfile(profile);
        setLoading(false);
      }, fail);
      stopProfile = () => {
        clearTimeout(timeout);
        unsubscribe();
      };
    });
    return () => {
      stopAuth();
      stopProfile?.();
    };
  }, [retry]);

  // Login
  const login = async (email, password) => {
    setAuthError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      await logAudit({
        action: 'USER_LOGIN',
        targetType: 'auth',
        targetId: cred.user.uid,
        targetName: email,
        user: cred.user,
      });
      return cred.user;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  // Sign up
  const signup = async (email, password, displayName) => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName) {
        await updateProfile(cred.user, { displayName });
      }

      const ref = doc(db, 'users', cred.user.uid);
      await runTransaction(db, async transaction => {
        if (!(await transaction.get(ref)).exists()) {
          transaction.set(ref, {
            uid: cred.user.uid,
            email: cred.user.email.toLowerCase(),
            displayName: displayName || email.split('@')[0],
            role: 'employee',
            status: 'pending_approval',
            createdAt: serverTimestamp(),
            lastLoginAt: serverTimestamp(),
          });
        }
      });

      await logAudit({
        action: 'USER_REGISTERED',
        targetType: 'auth',
        targetId: cred.user.uid,
        targetName: email,
        details: { role: 'employee', status: 'pending_approval' },
        user: cred.user,
      });

      return cred.user;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  // Password Reset
  const resetPassword = async (email) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  const refreshProfile = () => setRetry(value => value + 1);

  const logout = async () => {
    void logAudit({
      action: 'USER_LOGOUT', targetType: 'auth', targetId: user?.uid,
      targetName: user?.email, user,
    });
    await signOut(auth);
  };

  const isApproved = userProfile?.status === 'active' &&
    ['employee', 'admin'].includes(userProfile.role);
  const isAdmin = isApproved && userProfile.role === 'admin';
  const isEmployee = isApproved;

  return (
    <AuthContext.Provider
      value={{
        user,
        userProfile,
        loading,
        authError,
        isAdmin,
        isEmployee,
        isApproved,
        login,
        signup,
        resetPassword,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
