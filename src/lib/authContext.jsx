import React, { createContext, useState, useEffect, useCallback } from 'react';
import { getSupabase } from './supabase';
import { fetchRoles } from './databaseService';
import { INITIAL_ROLES } from './initialUsers';

export const AuthContext = createContext(null);

const IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 jam tidak ada aktivitas
const LAST_ACTIVITY_KEY = 'erp_last_activity_ts';
const LOGOUT_NOTICE_KEY = 'erp_logout_notice';

const readLastActivity = () => {
  try {
    const val = Number(sessionStorage.getItem(LAST_ACTIVITY_KEY) || 0);
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
};

const writeLastActivity = (ts = Date.now()) => {
  try {
    sessionStorage.setItem(LAST_ACTIVITY_KEY, String(ts));
  } catch {
    // ignore
  }
};

const clearActivityState = () => {
  try {
    sessionStorage.removeItem(LAST_ACTIVITY_KEY);
  } catch {
    // ignore
  }
};

/**
 * Autentikasi murni berbasis Supabase Auth (JWT server-side).
 * - TIDAK ada login plaintext.
 * - TIDAK ada password default / quick-login.
 * - TIDAK ada session user yang disimpan di localStorage manual (dikelola Supabase Auth SDK).
 * - Role dibaca dari tabel otoritatif `public.user_roles` (BUKAN user_metadata).
 */
export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [roles, setRoles] = useState(INITIAL_ROLES);
  const [loading, setLoading] = useState(true);

  const loadAuthorizedProfile = useCallback(async (authUser) => {
    if (!authUser) {
      setCurrentUser(null);
      return null;
    }

    const supabase = getSupabase();
    if (!supabase) {
      setCurrentUser(null);
      return null;
    }

    // Ambil role otoritatif dari tabel public.user_roles
    const [{ data: roleRow }, { data: profileRow }, fetchedRoles] = await Promise.all([
      supabase
        .from('user_roles')
        .select('role_name, role_id, is_active')
        .eq('user_id', authUser.id)
        .maybeSingle(),
      supabase
        .from('app_users')
        .select('id, full_name, department, phone, is_active, role')
        .eq('auth_user_id', authUser.id)
        .maybeSingle(),
      fetchRoles().catch(() => INITIAL_ROLES)
    ]);

    if (Array.isArray(fetchedRoles) && fetchedRoles.length > 0) {
      setRoles(fetchedRoles);
    }

    // Tolak jika akun tidak punya entri aktif di public.user_roles
    if (!roleRow || roleRow.is_active === false || profileRow?.is_active === false) {
      await supabase.auth.signOut();
      setCurrentUser(null);
      return null;
    }

    const userObj = {
      id: profileRow?.id || authUser.id,
      authUserId: authUser.id,
      email: authUser.email,
      fullName: profileRow?.full_name || authUser.email,
      role: roleRow.role_name,
      roleId: roleRow.role_id || null,
      department: profileRow?.department || '',
      phone: profileRow?.phone || '',
      isActive: true,
      lastLogin: authUser.last_sign_in_at || new Date().toISOString()
    };

    setCurrentUser(userObj);
    return userObj;
  }, []);

  useEffect(() => {
    let isMounted = true;
    // Hapus sisa key session lama jika masih ada di browser
    try {
      localStorage.removeItem('app_current_auth_user');
    } catch {
      // ignore
    }

    const supabase = getSupabase();
    if (!supabase) {
      setLoading(false);
      return undefined;
    }

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!isMounted) return;
        const sessionUser = data?.session?.user || null;
        if (sessionUser) {
          const lastTs = readLastActivity();
          if (lastTs > 0 && Date.now() - lastTs >= IDLE_TIMEOUT_MS) {
            await supabase.auth.signOut();
            clearActivityState();
            try {
              sessionStorage.setItem(LOGOUT_NOTICE_KEY, 'Sesi berakhir karena tidak ada aktivitas selama 2 jam. Silakan login kembali.');
            } catch {
              // ignore
            }
            setCurrentUser(null);
            return;
          }
          writeLastActivity();
        }
        await loadAuthorizedProfile(sessionUser);
      })
      .catch(() => {
        if (isMounted) setCurrentUser(null);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!isMounted) return;
      await loadAuthorizedProfile(session?.user || null);
      setLoading(false);
    });

    return () => {
      isMounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, [loadAuthorizedProfile]);

  const login = async (email, password) => {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        success: false,
        message: 'Supabase belum dikonfigurasi. Hubungi Administrator untuk menyetel koneksi database.'
      };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(email || '').trim().toLowerCase(),
      password: String(password || '')
    });

    if (error || !data?.user) {
      return {
        success: false,
        message: 'Email atau kata sandi tidak valid.'
      };
    }

    const profile = await loadAuthorizedProfile(data.user);
    if (!profile) {
      return {
        success: false,
        message: 'Akun Anda belum memiliki role aktif di sistem (user_roles). Hubungi Administrator.'
      };
    }

    writeLastActivity();
    try {
      sessionStorage.removeItem(LOGOUT_NOTICE_KEY);
    } catch {
      // ignore
    }
    return { success: true, user: profile };
  };

  const logout = useCallback(async (reason = '') => {
    const supabase = getSupabase();
    if (supabase) {
      await supabase.auth.signOut();
    }
    clearActivityState();
    if (reason) {
      try {
        sessionStorage.setItem(LOGOUT_NOTICE_KEY, reason);
      } catch {
        // ignore
      }
    }
    setCurrentUser(null);
  }, []);

  // Auto-logout setelah 2 jam tidak ada aktivitas (termasuk setelah komputer sleep)
  useEffect(() => {
    if (!currentUser) return undefined;

    if (!readLastActivity()) writeLastActivity();

    let lastRecorded = readLastActivity();
    const recordActivity = () => {
      const now = Date.now();
      if (now - lastRecorded >= 15000) {
        lastRecorded = now;
        writeLastActivity(now);
      }
    };

    const checkIdle = () => {
      const lastTs = readLastActivity();
      if (lastTs > 0 && Date.now() - lastTs >= IDLE_TIMEOUT_MS) {
        logout('Sesi berakhir karena tidak ada aktivitas selama 2 jam. Silakan login kembali.');
      }
    };

    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'mousemove'];
    events.forEach((ev) => window.addEventListener(ev, recordActivity, { passive: true }));
    document.addEventListener('visibilitychange', checkIdle);
    const intervalId = window.setInterval(checkIdle, 30000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      document.removeEventListener('visibilitychange', checkIdle);
      window.clearInterval(intervalId);
    };
  }, [currentUser, logout]);

  const getAccessToken = async () => {
    const supabase = getSupabase();
    if (!supabase) return '';
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || '';
  };

  const hasPermission = (permission) => {
    if (!currentUser) return false;
    if (currentUser.role === 'Admin') return true;
    const userRole = roles.find((r) => r.name === currentUser.role);
    if (!userRole || !Array.isArray(userRole.permissions)) return false;
    return userRole.permissions.includes(permission);
  };

  const isAdmin = currentUser?.role === 'Admin';

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        roles,
        isAuthenticated: Boolean(currentUser),
        isAdmin,
        login,
        logout,
        getAccessToken,
        hasPermission,
        loading
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
