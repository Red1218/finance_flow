import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  signUp,
  verifySignupOtp,
  setPassword,
  signInWithPassword,
  sendPasswordResetEmail,
  parseRecoveryCode,
  establishRecoverySession,
  getExistingSession,
  signOutUser,
} from './auth';
import { supabase } from '../supabaseClient';
import {
  InvalidEmailError,
  EmailAlreadyRegisteredError,
  WeakPasswordError,
  SamePasswordError,
  InvalidCredentialsError,
  InvalidOtpError,
  ExpiredOtpError,
  RateLimitedError,
  InvalidRecoveryLinkError,
  AuthNetworkError,
} from './authErrors';

jest.mock('../supabaseClient', () => ({
  AUTH_STORAGE_KEY: 'sb-test-auth-token',
  supabase: {
    auth: {
      signUp: jest.fn(),
      updateUser: jest.fn(),
      verifyOtp: jest.fn(),
      signInWithPassword: jest.fn(),
      resetPasswordForEmail: jest.fn(),
      exchangeCodeForSession: jest.fn(),
      getSession: jest.fn(),
      signOut: jest.fn(),
    },
  },
}));

function authError(code: string, message = 'boom', status = 400) {
  return { code, message, status };
}

describe('signUp', () => {
  beforeEach(() => jest.clearAllMocks());

  it('calls signUp with the email and password together', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ data: { user: { identities: [{ id: 'i1' }] } }, error: null });
    await signUp('a@b.com', 'S3cur3-Passw0rd');
    expect(supabase.auth.signUp).toHaveBeenCalledWith({ email: 'a@b.com', password: 'S3cur3-Passw0rd' });
  });

  it('throws EmailAlreadyRegisteredError when GoTrue returns an obfuscated user with no identities (already-registered email)', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ data: { user: { identities: [] } }, error: null });
    await expect(signUp('taken@b.com', 'pw')).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
  });

  it('throws InvalidEmailError for email_address_invalid', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ error: authError('email_address_invalid') });
    await expect(signUp('bad', 'pw')).rejects.toBeInstanceOf(InvalidEmailError);
  });

  it('throws EmailAlreadyRegisteredError for email_exists', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ error: authError('email_exists') });
    await expect(signUp('taken@b.com', 'pw')).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
  });

  it('throws EmailAlreadyRegisteredError for user_already_exists', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ error: authError('user_already_exists') });
    await expect(signUp('taken@b.com', 'pw')).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
  });

  it('throws WeakPasswordError for weak_password', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ error: authError('weak_password', 'Password should be at least 6 characters') });
    await expect(signUp('a@b.com', 'abc')).rejects.toBeInstanceOf(WeakPasswordError);
  });

  it('throws RateLimitedError for over_email_send_rate_limit', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ error: authError('over_email_send_rate_limit') });
    await expect(signUp('a@b.com', 'pw')).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('falls back to AuthNetworkError for an unrecognized code', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ error: authError('unexpected_failure') });
    await expect(signUp('a@b.com', 'pw')).rejects.toBeInstanceOf(AuthNetworkError);
  });
});

describe('verifySignupOtp', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns the session on success', async () => {
    const session = { user: { id: 'u1', is_anonymous: false } };
    (supabase.auth.verifyOtp as jest.Mock).mockResolvedValue({ data: { session }, error: null });
    const result = await verifySignupOtp('a@b.com', '123456');
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.com', token: '123456', type: 'signup' });
    expect(result).toBe(session);
  });

  it('throws InvalidOtpError for a 403 with "Token" in the message and no code (GoTrue\'s generic wrong/expired-code response)', async () => {
    (supabase.auth.verifyOtp as jest.Mock).mockResolvedValue({
      data: { session: null },
      error: { message: 'Token has expired or is invalid', status: 403 },
    });
    await expect(verifySignupOtp('a@b.com', '000000')).rejects.toBeInstanceOf(InvalidOtpError);
  });

  it('throws ExpiredOtpError for otp_expired', async () => {
    (supabase.auth.verifyOtp as jest.Mock).mockResolvedValue({ data: { session: null }, error: authError('otp_expired') });
    await expect(verifySignupOtp('a@b.com', '000000')).rejects.toBeInstanceOf(ExpiredOtpError);
  });
});

describe('setPassword', () => {
  beforeEach(() => jest.clearAllMocks());

  it('calls updateUser with the password', async () => {
    (supabase.auth.updateUser as jest.Mock).mockResolvedValue({ error: null });
    await setPassword('S3cur3-Passw0rd');
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'S3cur3-Passw0rd' });
  });

  it('throws WeakPasswordError for weak_password', async () => {
    (supabase.auth.updateUser as jest.Mock).mockResolvedValue({ error: authError('weak_password', 'Password should be at least 6 characters') });
    await expect(setPassword('abc')).rejects.toBeInstanceOf(WeakPasswordError);
  });

  it('throws SamePasswordError for same_password', async () => {
    (supabase.auth.updateUser as jest.Mock).mockResolvedValue({
      error: authError('same_password', 'New password should be different from the old password.', 422),
    });
    await expect(setPassword('S3cur3-Passw0rd')).rejects.toBeInstanceOf(SamePasswordError);
  });
});

describe('signInWithPassword', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns the session on success', async () => {
    const session = { user: { id: 'u1', is_anonymous: false } };
    (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ data: { session }, error: null });
    const result = await signInWithPassword('a@b.com', 'pw');
    expect(result).toBe(session);
  });

  it('throws InvalidCredentialsError for invalid_credentials', async () => {
    (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({
      data: { session: null },
      error: authError('invalid_credentials'),
    });
    await expect(signInWithPassword('a@b.com', 'wrong')).rejects.toBeInstanceOf(InvalidCredentialsError);
  });
});

describe('sendPasswordResetEmail', () => {
  beforeEach(() => jest.clearAllMocks());

  it('calls resetPasswordForEmail with the redirect URL', async () => {
    (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValue({ error: null });
    await sendPasswordResetEmail('a@b.com');
    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.com', {
      redirectTo: 'financeflow://reset-password',
    });
  });
});

describe('parseRecoveryCode', () => {
  it('parses the PKCE code from the query string', () => {
    expect(parseRecoveryCode('financeflow://reset-password?code=CCC')).toBe('CCC');
  });

  it('returns null when there is no code', () => {
    expect(parseRecoveryCode('financeflow://reset-password')).toBeNull();
  });

  it('ignores raw session tokens (a planted-session link)', () => {
    expect(parseRecoveryCode('financeflow://reset-password#access_token=AAA&refresh_token=BBB')).toBeNull();
    expect(parseRecoveryCode('financeflow://reset-password?access_token=AAA&refresh_token=BBB')).toBeNull();
  });
});

describe('establishRecoverySession', () => {
  beforeEach(() => jest.clearAllMocks());

  it('exchanges the code for a session', async () => {
    const session = { user: { id: 'u1', is_anonymous: false } };
    (supabase.auth.exchangeCodeForSession as jest.Mock).mockResolvedValue({ data: { session }, error: null });
    const result = await establishRecoverySession('financeflow://reset-password?code=CCC');
    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledWith('CCC');
    expect(result).toBe(session);
  });

  it('throws InvalidRecoveryLinkError for a token link and never sets a session from it', async () => {
    const url = 'financeflow://reset-password#access_token=AAA&refresh_token=BBB&type=recovery';
    await expect(establishRecoverySession(url)).rejects.toBeInstanceOf(InvalidRecoveryLinkError);
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('throws InvalidRecoveryLinkError when the exchange fails (missing verifier, expired/replayed code)', async () => {
    (supabase.auth.exchangeCodeForSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: { message: 'invalid' } });
    await expect(establishRecoverySession('financeflow://reset-password?code=CCC')).rejects.toBeInstanceOf(InvalidRecoveryLinkError);
  });
});

function session(overrides: Partial<{ is_anonymous: boolean }> = {}) {
  return { user: { is_anonymous: false, ...overrides } } as any;
}

describe('getExistingSession', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns a real session unchanged', async () => {
    const real = session();
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: real }, error: null });
    await expect(getExistingSession()).resolves.toBe(real);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('returns null when nothing is persisted', async () => {
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: null });
    await expect(getExistingSession()).resolves.toBeNull();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('signs out and returns null for a leftover anonymous session', async () => {
    const anon = session({ is_anonymous: true });
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: anon }, error: null });
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: null });
    await expect(getExistingSession()).resolves.toBeNull();
    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('throws when getSession errors', async () => {
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: new Error('boom') });
    await expect(getExistingSession()).rejects.toThrow('boom');
  });
});

describe('signOutUser', () => {
  beforeEach(() => jest.clearAllMocks());

  it('signs out offline too, dropping the saved session', async () => {
    await AsyncStorage.setItem('sb-test-auth-token', '{}');
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: { name: 'AuthRetryableFetchError', message: 'x' } });
    await signOutUser();
    expect(await AsyncStorage.getItem('sb-test-auth-token')).toBeNull();
  });

  it('throws when signOut errors', async () => {
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: new Error('boom') });
    await expect(signOutUser()).rejects.toThrow('boom');
  });
});
