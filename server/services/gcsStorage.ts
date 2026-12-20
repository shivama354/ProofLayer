import { Storage } from '@google-cloud/storage';
import type { ExtractedPage } from '../../shared/types.js';
import {
  CloudConfigurationError,
  getGcpProjectId,
  getGcsBucketName,
  isStorageConfigured,
} from './cloudConfig.js';

export interface UploadedPdfObjects {
  bucket: string;
  storagePath: string;
  extractedTextPath: string;
}

export interface BlobStorageService {
  readonly isConfigured: () => boolean;
  uploadDocumentArtifacts(params: {
    ownerId: string;
    projectId: string;
    documentId: string;
    pdfBuffer: Buffer;
    pages: ExtractedPage[];
  }): Promise<UploadedPdfObjects>;
  downloadExtractedPages(extractedTextPath: string): Promise<ExtractedPage[]>;
  downloadPdfBuffer(storagePath: string): Promise<Buffer>;
  deleteDocumentArtifacts(params: {
    storagePath: string;
    extractedTextPath: string;
  }): Promise<void>;
}

const MAX_CACHED_EXTRACTED_DOCS = 30;

export function buildDocumentStoragePaths(params: {
  ownerId: string;
  projectId: string;
  documentId: string;
}): { storagePath: string; extractedTextPath: string } {
  const safeOwner = params.ownerId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeProject = params.projectId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeDoc = params.documentId.replace(/[^a-zA-Z0-9._-]/g, '_');

  const prefix = `users/${safeOwner}/projects/${safeProject}/documents/${safeDoc}`;
  return {
    storagePath: `${prefix}/original.pdf`,
    extractedTextPath: `${prefix}/extracted-pages.json`,
  };
}

export class GcsStorageService implements BlobStorageService {
  private storageClient: Storage | null = null;
  private readonly pagesCache = new Map<string, ExtractedPage[]>();

  public isConfigured = (): boolean => {
    return isStorageConfigured();
  };

  private getBucket() {
    const projectId = getGcpProjectId();
    const bucketName = getGcsBucketName();
    if (!projectId || !bucketName || !isStorageConfigured()) {
      throw new CloudConfigurationError(
        'Google Cloud Storage is not configured. Set GCP_PROJECT_ID, GCS_BUCKET_NAME, and Google Cloud credentials in your server .env file.'
      );
    }

    if (!this.storageClient) {
      this.storageClient = new Storage({ projectId });
    }

    return {
      bucketName,
      bucket: this.storageClient.bucket(bucketName),
    };
  }

  private cachePages(key: string, pages: ExtractedPage[]): void {
    if (this.pagesCache.size >= MAX_CACHED_EXTRACTED_DOCS) {
      const oldest = this.pagesCache.keys().next().value;
      if (oldest) this.pagesCache.delete(oldest);
    }
    this.pagesCache.set(key, pages);
  }

  public async uploadDocumentArtifacts(params: {
    ownerId: string;
    projectId: string;
    documentId: string;
    pdfBuffer: Buffer;
    pages: ExtractedPage[];
  }): Promise<UploadedPdfObjects> {
    const { bucketName, bucket } = this.getBucket();
    const { storagePath, extractedTextPath } = buildDocumentStoragePaths(params);

    try {
      const pdfFile = bucket.file(storagePath);
      await pdfFile.save(params.pdfBuffer, {
        resumable: false,
        public: false,
        contentType: 'application/pdf',
        metadata: {
          cacheControl: 'private, no-store',
          metadata: {
            ownerId: params.ownerId,
            projectId: params.projectId,
            documentId: params.documentId,
          },
        },
      });

      const pagesFile = bucket.file(extractedTextPath);
      await pagesFile.save(Buffer.from(JSON.stringify(params.pages), 'utf8'), {
        resumable: false,
        public: false,
        contentType: 'application/json',
        metadata: {
          cacheControl: 'private, no-store',
          metadata: {
            ownerId: params.ownerId,
            projectId: params.projectId,
            documentId: params.documentId,
          },
        },
      });

      this.cachePages(extractedTextPath, params.pages);

      return {
        bucket: bucketName,
        storagePath,
        extractedTextPath,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new CloudConfigurationError(
        `Failed to store PDF in Google Cloud Storage bucket "${bucketName}". Verify the bucket exists, billing is active, and your service account has Storage Object Admin permissions. (${message})`,
        502
      );
    }
  }

  public async downloadExtractedPages(extractedTextPath: string): Promise<ExtractedPage[]> {
    const cached = this.pagesCache.get(extractedTextPath);
    if (cached) {
      return cached;
    }

    const { bucket } = this.getBucket();
    try {
      const [contents] = await bucket.file(extractedTextPath).download();
      const parsed = JSON.parse(contents.toString('utf8')) as ExtractedPage[];
      this.cachePages(extractedTextPath, parsed);
      return parsed;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new CloudConfigurationError(
        `Failed to load extracted PDF text from Google Cloud Storage (${message}).`,
        502
      );
    }
  }

  public async downloadPdfBuffer(storagePath: string): Promise<Buffer> {
    const { bucket } = this.getBucket();
    try {
      const [contents] = await bucket.file(storagePath).download();
      return contents;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new CloudConfigurationError(
        `Failed to download PDF from Google Cloud Storage (${message}).`,
        502
      );
    }
  }

  public async deleteDocumentArtifacts(params: {
    storagePath: string;
    extractedTextPath: string;
  }): Promise<void> {
    const { bucket } = this.getBucket();
    this.pagesCache.delete(params.extractedTextPath);

    await Promise.all([
      bucket.file(params.storagePath).delete({ ignoreNotFound: true }),
      bucket.file(params.extractedTextPath).delete({ ignoreNotFound: true }),
    ]);
  }
}
