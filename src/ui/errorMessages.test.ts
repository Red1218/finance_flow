import { authErrorMessage, transferErrorMessage } from './errorMessages';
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
} from '../data/repositories/authErrors';
import { PersistenceError, TransactionNotFoundError } from '../application/transactions/errors';
import { SameAccountTransferError } from '../domain/transactionRules';

describe('authErrorMessage', () => {
  it('maps each typed error to its message', () => {
    expect(authErrorMessage(new InvalidEmailError())).toBe('Enter a valid email address');
    expect(authErrorMessage(new EmailAlreadyRegisteredError())).toBe(
      'This email already has an account — sign in instead'
    );
    expect(authErrorMessage(new WeakPasswordError('Password should be at least 6 characters'))).toBe(
      'Password should be at least 6 characters'
    );
    expect(authErrorMessage(new SamePasswordError())).toBe('Your new password must be different from your current one');
    expect(authErrorMessage(new InvalidCredentialsError())).toBe('Incorrect email or password');
    expect(authErrorMessage(new InvalidOtpError())).toBe("That code isn't right — check and try again");
    expect(authErrorMessage(new ExpiredOtpError())).toBe('That code expired — request a new one');
    expect(authErrorMessage(new RateLimitedError())).toBe('Too many attempts — wait a minute and try again');
    expect(authErrorMessage(new InvalidRecoveryLinkError())).toBe('This link has expired or was already used — request a new one');
  });

  it('falls back to a generic message for AuthNetworkError and anything unrecognized', () => {
    expect(authErrorMessage(new AuthNetworkError())).toBe("Couldn't connect — check your connection and try again");
    expect(authErrorMessage(new Error('something else'))).toBe("Couldn't connect — check your connection and try again");
  });
});

// Error classes set message/name as class fields; this proves the fields
// override Error's own (empty) message, since some screens show e.message.
describe('field-style error classes', () => {
  it('carry their message and name', () => {
    const e = new TransactionNotFoundError();
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe("That transaction couldn't be found");
    expect(e.name).toBe('TransactionNotFoundError');
    expect(new InvalidEmailError().message).toBe('Invalid email address');
  });
});

describe('transferErrorMessage', () => {
  it('warns that a transfer cut off by the connection may already have saved', () => {
    expect(transferErrorMessage(new PersistenceError('AbortError: Aborted'))).toMatch(/may have saved/);
    expect(transferErrorMessage(new SameAccountTransferError())).toBe('Choose two different accounts');
  });
});
