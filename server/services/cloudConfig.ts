import fs from 'node:fs';
import type { AuthMode, FirebaseClientConfig } from '../../shared/types.js';

export class CloudConfigurationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'CloudConfigurationError';
    this.statusCode = statusCode;
  }
}

export class AuthorizationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = 'AuthorizationError';
    this.statusCode = statusCode;
  }
}

export class NotFoundError extends Error {
  public readonly statusCode = 404;

  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ValidationError extends Error {
  public readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function cleanEnvValue(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (
    trimmed === 'your-gcp-project-id' ||
    trimmed === 'prooflayer-pdfs-your-project-id' ||
    trimmed === 'your_gemini_api_key_here'
  ) {
    return null;
  }
  return trimmed;
}

export function isRunningOnCloudRun(): boolean {
  return Boolean(process.env.K_SERVICE || process.env.CLOUD_RUN_JOB);
}

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production' || isRunningOnCloudRun();
}

export function getGcpProjectId(): string | null {
  return (
    cleanEnvValue(process.env.GCP_PROJECT_ID) ||
    cleanEnvValue(process.env.GOOGLE_CLOUD_PROJECT) ||
    cleanEnvValue(process.env.GCLOUD_PROJECT)
  );
}

export function getGcsBucketName(): string | null {
  return cleanEnvValue(process.env.GCS_BUCKET_NAME);
}

export function getFirestoreDatabaseId(): string {
  return cleanEnvValue(process.env.FIRESTORE_DATABASE_ID) || '(default)';
}

export function hasGoogleCredentialsAvailable(): boolean {
  // On Cloud Run / GCE / GKE, metadata server provides ADC automatically
  if (isRunningOnCloudRun()) {
    return true;
  }

  const credPath = cleanEnvValue(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  if (credPath && fs.existsSync(credPath)) {
    return true;
  }

  // Check standard gcloud Application Default Credentials location
  const appData = process.env.APPDATA;
  const home = process.env.HOME || process.env.USERPROFILE;
  const adcCandidates = [
    appData ? `${appData}\\gcloud\\application_default_credentials.json` : null,
    home ? `${home}/.config/gcloud/application_default_credentials.json` : null,
  ].filter((p): p is string => Boolean(p));

  return adcCandidates.some((p) => fs.existsSync(p));
}

export function isFirestoreConfigured(): boolean {
  return Boolean(getGcpProjectId() && hasGoogleCredentialsAvailable());
}

export function isStorageConfigured(): boolean {
  return Boolean(getGcpProjectId() && getGcsBucketName() && hasGoogleCredentialsAvailable());
}

export function getFirebaseClientConfig(): FirebaseClientConfig | null {
  const apiKey = cleanEnvValue(process.env.FIREBASE_WEB_API_KEY);
  const authDomain = cleanEnvValue(process.env.FIREBASE_WEB_AUTH_DOMAIN);
  const projectId =
    cleanEnvValue(process.env.FIREBASE_WEB_PROJECT_ID) || getGcpProjectId();
  const appId = cleanEnvValue(process.env.FIREBASE_WEB_APP_ID);

  if (!apiKey || !authDomain || !projectId || !appId) {
    return null;
  }

  return { apiKey, authDomain, projectId, appId };
}

export function getAuthMode(): AuthMode {
  const explicit = process.env.AUTH_MODE?.trim().toLowerCase();

  if (explicit === 'firebase') {
    return 'firebase';
  }

  // Allow explicit local development auth ONLY outside production / Cloud Run
  const allowDev = process.env.ALLOW_DEV_AUTH?.trim().toLowerCase() === 'true';
  if ((explicit === 'dev' || allowDev) && !isProductionEnv()) {
    return 'dev';
  }

  if (getFirebaseClientConfig() && getGcpProjectId()) {
    return 'firebase';
  }

  return 'unconfigured';
}

export function getMissingCloudSetup(): string[] {
  const missing: string[] = [];
  if (!getGcpProjectId()) {
    missing.push('Set GCP_PROJECT_ID in .env to your Google Cloud project ID.');
  }
  if (!getGcsBucketName()) {
    missing.push('Set GCS_BUCKET_NAME in .env to your private Google Cloud Storage bucket name.');
  }
  if (!hasGoogleCredentialsAvailable()) {
    missing.push(
      'Authenticate with Google Cloud (set GOOGLE_APPLICATION_CREDENTIALS to a service account JSON key or run `gcloud auth application-default login`).'
    );
  }
  if (getAuthMode() === 'unconfigured') {
    missing.push(
      'Configure Firebase Authentication (AUTH_MODE=firebase + FIREBASE_WEB_* variables) or enable local dev mode (AUTH_MODE=dev and ALLOW_DEV_AUTH=true) for local testing.'
    );
  }
  return missing;
}
