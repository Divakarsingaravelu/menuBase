import DocumentIntelligence, {
  getLongRunningPoller,
  isUnexpected,
  type AnalyzeOperationOutput,
} from '@azure-rest/ai-document-intelligence';
import { DefaultAzureCredential, ManagedIdentityCredential } from '@azure/identity';
import { env } from './env.js';
import {
  parseAzureLayoutResult,
  parseRawMenuText,
  SAMPLE_EXTRACTED_MENU_TEXT,
  type AzureAnalyzeResultLike,
  type MenuExtractionResult,
} from './menuParser.js';

export const DI_MODEL_ID = 'prebuilt-layout';
export const DI_API_VERSION = '2024-11-30';

export type DocumentIntelligenceMode = 'azure' | 'local_fallback';
export type DocumentIntelligenceAuthMode =
  | 'api_key'
  | 'default_azure_credential'
  | 'managed_identity'
  | 'none';

export function getDocumentIntelligenceConfig() {
  const endpoint = env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT.trim();
  const key = env.AZURE_DOCUMENT_INTELLIGENCE_KEY.trim();
  const tier = env.AZURE_DOCUMENT_INTELLIGENCE_TIER;

  if (!endpoint) {
    return {
      configured: false,
      mode: 'local_fallback' as DocumentIntelligenceMode,
      authMode: 'none' as DocumentIntelligenceAuthMode,
      endpoint: '',
      tier,
      modelId: DI_MODEL_ID,
      apiVersion: DI_API_VERSION,
    };
  }

  let authMode: DocumentIntelligenceAuthMode = 'managed_identity';
  if (key) {
    authMode = 'api_key';
  } else if (env.NODE_ENV === 'development') {
    authMode = 'default_azure_credential';
  }

  return {
    configured: true,
    mode: 'azure' as DocumentIntelligenceMode,
    authMode,
    endpoint,
    tier,
    modelId: DI_MODEL_ID,
    apiVersion: DI_API_VERSION,
  };
}

function createDocumentIntelligenceClient() {
  const endpoint = env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT.trim();
  const key = env.AZURE_DOCUMENT_INTELLIGENCE_KEY.trim();

  if (key) {
    return DocumentIntelligence(endpoint, { key }, { apiVersion: DI_API_VERSION });
  }

  // Per Azure auth best practices: DefaultAzureCredential only for local dev;
  // deterministic ManagedIdentityCredential in production.
  const credential =
    env.NODE_ENV === 'development'
      ? new DefaultAzureCredential()
      : env.AZURE_CLIENT_ID
        ? new ManagedIdentityCredential(env.AZURE_CLIENT_ID)
        : new ManagedIdentityCredential();

  return DocumentIntelligence(endpoint, credential, { apiVersion: DI_API_VERSION });
}

export interface AnalyzeMenuCardResult {
  mode: DocumentIntelligenceMode;
  auth_mode: DocumentIntelligenceAuthMode;
  model_id: string;
  api_version: string;
  request_id: string | null;
  warnings: string[];
  extraction: MenuExtractionResult;
}

export async function analyzeMenuCardBuffer(params: {
  buffer?: Buffer;
  detectedFormat?: string;
  rawText?: string;
}): Promise<AnalyzeMenuCardResult> {
  const config = getDocumentIntelligenceConfig();

  // Direct text input path (works in both modes for pasted OCR/menu text)
  if (params.rawText && params.rawText.trim()) {
    return {
      mode: 'local_fallback',
      auth_mode: config.authMode,
      model_id: DI_MODEL_ID,
      api_version: DI_API_VERSION,
      request_id: null,
      warnings: [
        'Parsed pasted raw menu text locally without calling Azure AI Document Intelligence.',
      ],
      extraction: parseRawMenuText(params.rawText, 'text'),
    };
  }

  if (!params.buffer) {
    throw new Error('Provide a PDF/image menu card file or raw menu text.');
  }

  // If uploaded file is plain text, parse directly
  if (params.detectedFormat === 'txt') {
    const content = params.buffer.toString('utf8');
    return {
      mode: 'local_fallback',
      auth_mode: config.authMode,
      model_id: DI_MODEL_ID,
      api_version: DI_API_VERSION,
      request_id: null,
      warnings: [
        'Plain-text file parsed locally. Upload a PDF or photo with Azure configured to run prebuilt-layout OCR.',
      ],
      extraction: parseRawMenuText(content, 'text'),
    };
  }

  // Live Azure AI Document Intelligence prebuilt-layout (v4.0, 2024-11-30)
  if (config.configured) {
    const client = createDocumentIntelligenceClient();
    const base64Source = params.buffer.toString('base64');

    const initialResponse = await client
      .path('/documentModels/{modelId}:analyze', DI_MODEL_ID)
      .post({
        contentType: 'application/json',
        queryParameters: {
          outputContentFormat: 'markdown',
        },
        body: {
          base64Source,
        },
      });

    const requestId =
      typeof initialResponse.headers?.['apim-request-id'] === 'string'
        ? initialResponse.headers['apim-request-id']
        : null;

    if (isUnexpected(initialResponse)) {
      const msg =
        initialResponse.body?.error?.message ||
        `Azure Document Intelligence request failed (HTTP ${initialResponse.status}).`;
      const err = new Error(msg) as Error & { statusCode?: number; requestId?: string | null };
      err.statusCode = Number(initialResponse.status) || 502;
      err.requestId = requestId;
      throw err;
    }

    const poller = getLongRunningPoller(client, initialResponse);
    const finalResponse = await poller.pollUntilDone();

    if (isUnexpected(finalResponse)) {
      const msg =
        finalResponse.body?.error?.message ||
        `Azure Document Intelligence polling failed (HTTP ${finalResponse.status}).`;
      const err = new Error(msg) as Error & { statusCode?: number; requestId?: string | null };
      err.statusCode = Number(finalResponse.status) || 502;
      err.requestId =
        typeof finalResponse.headers?.['apim-request-id'] === 'string'
          ? finalResponse.headers['apim-request-id']
          : requestId;
      throw err;
    }

    const operationOutput = finalResponse.body as AnalyzeOperationOutput;
    const analyzeResult = (operationOutput.analyzeResult ?? {}) as AzureAnalyzeResultLike;
    const warnings: string[] = [];

    if (config.tier === 'F0') {
      warnings.push(
        'F0 tier processes only the first 2 pages of multi-page PDF menu cards.'
      );
    }

    return {
      mode: 'azure',
      auth_mode: config.authMode,
      model_id: DI_MODEL_ID,
      api_version: DI_API_VERSION,
      request_id:
        typeof finalResponse.headers?.['apim-request-id'] === 'string'
          ? finalResponse.headers['apim-request-id']
          : requestId,
      warnings,
      extraction: parseAzureLayoutResult(analyzeResult),
    };
  }

  // Clearly labeled local fallback when Azure endpoint is not configured
  return {
    mode: 'local_fallback',
    auth_mode: 'none',
    model_id: DI_MODEL_ID,
    api_version: DI_API_VERSION,
    request_id: null,
    warnings: [
      'AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT is not configured — binary OCR could not run against Azure. Returning a parsed sample layout so you can preview cleaning, validation (including missing name & invalid price), and sync JSON. Set AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT to analyze real PDFs and photos via prebuilt-layout (2024-11-30).',
    ],
    extraction: parseRawMenuText(SAMPLE_EXTRACTED_MENU_TEXT, 'line'),
  };
}
