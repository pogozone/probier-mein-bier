import {
  MongoError,
  MongoNetworkError,
  MongoNotConnectedError,
  MongoOperationTimeoutError,
  MongoServerError,
  MongoServerSelectionError,
} from 'mongodb';

/** Distinguish database availability, request deadlines and rejected queries. */
export function databaseErrorResponse(error: unknown) {
  if (!(error instanceof MongoError)) return null;
  if (error instanceof MongoServerError && error.code === 11000)
    return { status: 409, error: 'Eintrag bereits vorhanden.' };
  if (
    error instanceof MongoNetworkError ||
    error instanceof MongoServerSelectionError ||
    error instanceof MongoNotConnectedError
  )
    return {
      status: 503,
      error: 'MongoDB nicht erreichbar. Verbindung und Serverprotokoll prüfen.',
    };
  if (
    error instanceof MongoOperationTimeoutError ||
    (error instanceof MongoServerError && error.code === 50)
  )
    return {
      status: 504,
      error:
        'Datenbankabfrage hat das Zeitlimit überschritten. Bitte erneut versuchen.',
    };
  const code =
    error instanceof MongoServerError && typeof error.code === 'number'
      ? ' (MongoDB-Code ' + error.code + ')'
      : '';
  return {
    status: 500,
    error:
      'Datenbankabfrage fehlgeschlagen' + code + '. Serverprotokoll prüfen.',
  };
}
