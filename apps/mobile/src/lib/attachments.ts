import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from './supabase';

export type PickedFile = { uri: string; name: string; mimeType: string; size: number | null };

const BUCKET = 'leave-attachments';
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = ['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'application/pdf'];

export async function takePhoto(): Promise<PickedFile | 'denied' | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return 'denied';
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.fileName ?? 'photo.jpg', mimeType: a.mimeType ?? 'image/jpeg', size: a.fileSize ?? null };
}

export async function chooseFile(): Promise<PickedFile | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.name, mimeType: a.mimeType ?? 'application/octet-stream', size: a.size ?? null };
}

/** Uploads into the signed-in employee's own folder and returns the storage path. */
export async function uploadLeaveAttachment(employeeId: string, file: PickedFile): Promise<string> {
  if (!ALLOWED.includes(file.mimeType)) throw new Error('Use a photo (JPG, PNG, HEIC) or a PDF.');
  if (file.size !== null && file.size > MAX_BYTES) throw new Error('That file is over 10 MB.');
  const bytes = await new File(file.uri).arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) throw new Error('That file is over 10 MB.');
  const ext = file.mimeType === 'application/pdf' ? 'pdf' : file.mimeType.split('/')[1] === 'jpeg' ? 'jpg' : file.mimeType.split('/')[1];
  const path = `${employeeId}/${Crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: file.mimeType, upsert: false });
  if (error) throw new Error("Couldn't upload the file. Try again.");
  return path;
}

/** A short-lived link to view an attachment (only works if you're allowed to see it). */
export async function attachmentUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw new Error("Couldn't open the document.");
  return data.signedUrl;
}
