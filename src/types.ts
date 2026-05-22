export type SteamAccount = {
  steamId: string;
  personaName: string | null;
  path: string;
  hasDeadlockConfig: boolean;
  fileCount: number;
  folderSize: number;
  modifiedAt: string | null;
};

export type SyncResult = {
  targetSteamId: string;
  backupPath: string | null;
  copiedPath: string;
};

export type BackupEntry = {
  name: string;
  targetSteamId: string;
  path: string;
  createdAt: string | null;
  fileCount: number;
  folderSize: number;
};
