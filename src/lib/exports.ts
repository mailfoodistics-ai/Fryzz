import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';

function safeName(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
}

export async function shareTextFile(fileName: string, content: string, mimeType = 'text/csv'): Promise<string> {
  const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!directory) throw new Error('File storage is not available on this device.');
  const uri = `${directory}${safeName(fileName)}`;
  await FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType, dialogTitle: fileName });
  }
  return uri;
}

export async function sharePdf(fileName: string, html: string): Promise<string> {
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: fileName });
  }
  return uri;
}

export async function shareBackupFile(fileName: string, content: string): Promise<string> {
  return shareTextFile(fileName, content, 'application/json');
}
