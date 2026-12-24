import { Alert } from 'react-native';
import { transactionErrorMessage } from './errorMessages';

// For forms and switches with no error line of their own.
export function showSaveError(error: unknown): void {
  Alert.alert('Not saved', transactionErrorMessage(error));
}
