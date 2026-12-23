import type { ReadFileRequest } from '@/features/records';
import { apiClient } from '@/lib/api-client';
import type {
  ImportClass,
  ImportJob,
  ImportPlan,
  ImportReport,
  ImportReportListItem,
  ImportRequest,
  SyncLog,
  SyncRunRequest,
  SyncRunResult,
  SyncSource,
  SyncSourceDetail,
  SyncSourceInput,
  UploadedTable,
} from '../types';

/** Raw BFF calls for data import and sync sources. Components use the hooks, never this file. */

const BASE = '/admin/data-import';

export const getImportClasses = () => apiClient.get<{ classes: ImportClass[] }>(`${BASE}/classes`);

/** The file travels base64-encoded; the BFF reads any common kind. */
export const readFile = (request: ReadFileRequest) => apiClient.post<UploadedTable>(`${BASE}/read`, request);

export const previewImport = (className: string, request: ImportRequest) =>
  apiClient.post<ImportPlan>(`${BASE}/${className}/preview`, request);
export const runImport = (className: string, request: ImportRequest) =>
  apiClient.post<ImportReport>(`${BASE}/${className}/run`, request);
/** Starts the import in the background; poll getImportJob for its progress. */
export const startImport = (className: string, request: ImportRequest) =>
  apiClient.post<ImportJob>(`${BASE}/${className}/start`, request);
export const getImportJob = (id: string) => apiClient.get<ImportJob>(`${BASE}/jobs/${id}`);

export const getReports = () => apiClient.get<{ reports: ImportReportListItem[] }>(`${BASE}/reports`);
export const getReport = (id: string) => apiClient.get<ImportReport>(`${BASE}/reports/${id}`);
export const downloadReport = (id: string) => apiClient.getBlob(`${BASE}/reports/${id}/download`);

export const getSyncSources = () => apiClient.get<{ sources: SyncSource[] }>(`${BASE}/sync-sources`);
export const getSyncSource = (id: string) => apiClient.get<SyncSourceDetail>(`${BASE}/sync-sources/${id}`);
export const createSyncSource = (input: SyncSourceInput) =>
  apiClient.post<SyncSourceDetail>(`${BASE}/sync-sources`, input);
export const updateSyncSource = (id: string, input: SyncSourceInput) =>
  apiClient.put<SyncSourceDetail>(`${BASE}/sync-sources/${id}`, input);
export const deleteSyncSource = (id: string) => apiClient.delete<{ ok: true }>(`${BASE}/sync-sources/${id}`);
export const getSyncLog = (id: string, logId: number) =>
  apiClient.get<SyncLog>(`${BASE}/sync-sources/${id}/logs/${logId}`);
export const runSyncSource = (id: string, request: SyncRunRequest) =>
  apiClient.post<SyncRunResult>(`${BASE}/sync-sources/${id}/run`, request);
