import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { ApiError, uploadApi, type UploadContentType } from '@/lib/api';
import { IMPORT_PICKER_TYPES, UNSUPPORTED_IMPORT_MESSAGE, checkImportFile } from '@/lib/plan-import';

export type PlanFileUpload =
  | { status: 'uploaded'; key: string }
  /** The coach backed out of the picker. Not an error: show nothing. */
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

/** Same as image-upload.ts: S3 signs the content type, so native streams the file with exactly that header. */
async function putToS3(
  uploadUrl: string,
  asset: DocumentPicker.DocumentPickerAsset,
  contentType: UploadContentType,
): Promise<number | null> {
  if (Platform.OS === 'web' || asset.file) {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: asset.file ?? (await (await fetch(asset.uri)).blob()),
    });
    return response.ok ? null : response.status;
  }

  const result = await FileSystem.uploadAsync(uploadUrl, asset.uri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': contentType },
  });
  return result.status >= 200 && result.status < 300 ? null : result.status;
}

function uploadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return error.message;
    if (error.status === 400) return UNSUPPORTED_IMPORT_MESSAGE;
    if (error.status === 401) return 'Your session has expired. Please sign in again.';
    if (error.status === 503) return 'File uploads aren’t available right now. You can fill the plan in by hand.';
  }
  return 'Your file couldn’t be uploaded. Try again, or fill the plan in by hand.';
}

/**
 * Picks a plan file and puts it in S3 for the import route to read.
 * `onUploading` runs once a file is chosen, so the screen can say what is happening.
 */
export async function pickAndUploadPlanFile(onUploading: () => void): Promise<PlanFileUpload> {
  let picked: DocumentPicker.DocumentPickerResult;
  try {
    picked = await DocumentPicker.getDocumentAsync({
      type: IMPORT_PICKER_TYPES,
      multiple: false,
      copyToCacheDirectory: true,
      base64: false,
    });
  } catch {
    return { status: 'error', message: 'Couldn’t open your files. Try again, or fill the plan in by hand.' };
  }

  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return { status: 'cancelled' };

  const check = checkImportFile({
    mimeType: asset.mimeType ?? asset.file?.type,
    name: asset.name,
    size: asset.file?.size ?? asset.size,
  });
  if (!check.ok) return { status: 'error', message: check.message };

  onUploading();
  try {
    const { uploadUrl, key } = await uploadApi.presign({ contentType: check.contentType, purpose: 'plan-import' });
    const failedStatus = await putToS3(uploadUrl, asset, check.contentType);
    if (failedStatus !== null) {
      console.warn('[document-upload] S3 rejected the PUT', { platform: Platform.OS, status: failedStatus });
      return { status: 'error', message: 'Your file couldn’t be uploaded. Try again, or fill the plan in by hand.' };
    }
    return { status: 'uploaded', key };
  } catch (error) {
    console.warn('[document-upload] upload failed', { platform: Platform.OS, error: String(error) });
    return { status: 'error', message: uploadErrorMessage(error) };
  }
}
