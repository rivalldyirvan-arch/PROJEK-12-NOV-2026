import React, { createContext, useState, useEffect, useCallback } from 'react';
import { getSupabase } from './supabase';
import { fetchRoles } from './databaseService';
import { INITIAL_ROLES } from './initialUsers';

export const AuthContext = createContext(null);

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
        await loadAuthorizedProfile(data?.session?.user || null);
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

    return { success: true, user: profile };
  };

  const logout = async () => {
    const supabase = getSupabase();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setCurrentUser(null);
  };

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
