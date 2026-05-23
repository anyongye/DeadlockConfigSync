import {
  Archive,
  Check,
  Cloud,
  Database,
  Folder,
  FolderSync,
  Gamepad2,
  HardDrive,
  History,
  Info,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserRound
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { BackupEntry, SteamAccount, SyncResult } from "./types";

const appWindow = getCurrentWindow();
const APP_VERSION = "1.3";

type NavId = "accounts" | "sync" | "backups" | "about";
type AppSettings = {
  pinnedSourceId: string | null;
  cachedAccounts: SteamAccount[];
  backupRetentionLimit: number | null;
};

const t = {
  ready: "\u51c6\u5907\u5c31\u7eea\u3002",
  accounts: "\u8d26\u53f7\u5e93",
  sync: "\u914d\u7f6e\u540c\u6b65",
  backups: "\u5907\u4efd\u5386\u53f2",
  about: "\u5173\u4e8e",
  title: "\u914d\u7f6e\u540c\u6b65",
  subtitle: "\u5728\u4e0d\u540c Steam \u8d26\u53f7\u4e4b\u95f4\u5907\u4efd\u3001\u6062\u590d\u6216\u540c\u6b65 Deadlock \u914d\u7f6e\u3002",
  search: "\u641c\u7d22\u8d26\u53f7...",
  openFolder: "\u6253\u5f00\u6587\u4ef6\u5939",
  scan: "\u626b\u63cf\u8d26\u53f7",
  appidFolder: "Deadlock AppID \u76ee\u5f55",
  fixedScope: "\u540c\u6b65\u8303\u56f4\u56fa\u5b9a\u4e3a Steam\\\\userdata\\\\[steamid]\\\\1422450",
  pathPlaceholder: "\u81ea\u52a8\u68c0\u6d4b Steam userdata \u76ee\u5f55\uff0c\u6216\u624b\u52a8\u8f93\u5165",
  backupBeforeSync: "\u540c\u6b65\u524d\u81ea\u52a8\u5907\u4efd\u76ee\u6807\u8d26\u53f7\u539f\u76ee\u5f55",
  found: "\u5df2\u53d1\u73b0",
  accountsUnit: "\u4e2a\u8d26\u53f7",
  filesUnit: "\u4e2a\u6587\u4ef6",
  syncNow: "\u7acb\u5373\u540c\u6b65",
  source: "\u6e90\u8d26\u53f7",
  targets: "\u76ee\u6807\u8d26\u53f7",
  copyToTargets: "\u590d\u5236\u5230\u76ee\u6807",
  copyFromSource: "\u4ece\u6e90\u8d26\u53f7\u590d\u5236",
  setSource: "\u8bbe\u4e3a\u6e90\u8d26\u53f7",
  selectTarget: "\u9009\u4e3a\u76ee\u6807",
  noModifiedTime: "\u6682\u65e0\u4fee\u6539\u65f6\u95f4",
  file: "\u6587\u4ef6",
  syncLog: "\u540c\u6b65\u65e5\u5fd7",
  noProfile: "\u672a\u9009\u62e9\u914d\u7f6e",
  accountSummary: "\u5df2\u68c0\u6d4b\u5230\u7684 Steam \u8d26\u53f7\u4e0e Deadlock \u914d\u7f6e\u76ee\u5f55\u3002",
  backupSummary: "\u5907\u4efd\u4f1a\u5728\u540c\u6b65\u524d\u81ea\u52a8\u521b\u5efa\uff0c\u4e0e app-settings.json \u4fdd\u5b58\u5728\u540c\u4e00\u4e2a\u5e94\u7528\u6570\u636e\u76ee\u5f55\u3002",
  aboutSummary: "Deadlock Config Sync \u7684\u7248\u672c\u4e0e\u9879\u76ee\u4fe1\u606f\u3002",
  emptyPage: "\u8be5\u9875\u9762\u6b63\u5728\u5efa\u8bbe\u4e2d\uff0c\u5f53\u524d\u7248\u672c\u5148\u4fdd\u7559\u5165\u53e3\u548c\u72b6\u6001\u4fe1\u606f\u3002",
  scanFailed: "\u626b\u63cf\u5931\u8d25",
  syncFailed: "\u540c\u6b65\u5931\u8d25",
  chooseAccounts: "\u8bf7\u5148\u9009\u62e9\u6e90\u8d26\u53f7\u548c\u81f3\u5c11\u4e00\u4e2a\u76ee\u6807\u8d26\u53f7",
  backup: "\u5907\u4efd",
  none: "\u65e0"
};

const demoAccounts: SteamAccount[] = [
  {
    steamId: "76561198000000001",
    personaName: "Player One",
    path: "C:\\Program Files (x86)\\Steam\\userdata\\76561198000000001\\1422450",
    hasDeadlockConfig: true,
    fileCount: 18,
    folderSize: 126400,
    modifiedAt: "2026-05-21 16:42"
  },
  {
    steamId: "76561198000000002",
    personaName: "Player Two",
    path: "C:\\Program Files (x86)\\Steam\\userdata\\76561198000000002\\1422450",
    hasDeadlockConfig: true,
    fileCount: 12,
    folderSize: 98220,
    modifiedAt: "2026-05-20 23:10"
  }
];

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function App() {
  const [steamPath, setSteamPath] = useState("");
  const [accounts, setAccounts] = useState<SteamAccount[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [pinnedSourceId, setPinnedSourceId] = useState("");
  const [targetIds, setTargetIds] = useState<string[]>([]);
  const [logs, setLogs] = useState<string[]>([t.ready]);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [selectedBackupNames, setSelectedBackupNames] = useState<string[]>([]);
  const [backupRetentionLimit, setBackupRetentionLimit] = useState("0");
  const [isBusy, setIsBusy] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeNav, setActiveNav] = useState<NavId>("sync");
  const [dialog, setDialog] = useState<{ kind: "success" | "error"; title: string; message: string } | null>(null);

  const rawVisibleAccounts = accounts.length > 0 ? accounts : demoAccounts;
  const visibleAccounts = useMemo(() => {
    if (!pinnedSourceId) return rawVisibleAccounts;

    return [...rawVisibleAccounts].sort((first, second) => {
      if (first.steamId === pinnedSourceId) return -1;
      if (second.steamId === pinnedSourceId) return 1;
      return 0;
    });
  }, [rawVisibleAccounts, pinnedSourceId]);
  const sourceAccount = visibleAccounts.find((account) => account.steamId === sourceId) ?? visibleAccounts[0];
  const targetAccounts = visibleAccounts.filter((account) => account.steamId !== sourceAccount?.steamId);
  const totalTargets = targetIds.filter((id) => id !== sourceAccount?.steamId).length;
  const totalFiles = useMemo(() => visibleAccounts.reduce((sum, account) => sum + account.fileCount, 0), [visibleAccounts]);
  const viewMeta = {
    accounts: { title: t.accounts, subtitle: t.accountSummary },
    sync: { title: t.title, subtitle: t.subtitle },
    backups: { title: t.backups, subtitle: t.backupSummary },
    about: { title: t.about, subtitle: t.aboutSummary }
  }[activeNav];

  function pushLog(message: string) {
    const time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    setLogs((current) => [`${time}  ${message}`, ...current].slice(0, 8));
  }

  async function refreshBackups() {
    try {
      const nextBackups = await invoke<BackupEntry[]>("list_backups");
      setBackups(nextBackups);
      setSelectedBackupNames((current) =>
        current.filter((name) => nextBackups.some((backup) => backup.name === name))
      );
    } catch (error) {
      pushLog(`\u8bfb\u53d6\u5907\u4efd\u5386\u53f2\u5931\u8d25\uff1a${String(error)}`);
    }
  }

  useEffect(() => {
    let canceled = false;

    async function loadInitialState() {
      try {
        const settings = await invoke<AppSettings>("load_settings");
        const savedPinnedSourceId = settings.pinnedSourceId ?? "";
        setBackupRetentionLimit(String(settings.backupRetentionLimit ?? 0));
        if (!canceled && settings.cachedAccounts.length > 0) {
          setPinnedSourceId(savedPinnedSourceId);
          setAccounts(settings.cachedAccounts);
          const cachedSourceId = settings.cachedAccounts.some((account) => account.steamId === savedPinnedSourceId)
            ? savedPinnedSourceId
            : settings.cachedAccounts[0]?.steamId || "";
          setSourceId(cachedSourceId);
          pushLog(`\u5df2\u8bfb\u53d6\u4e0a\u6b21\u626b\u63cf\u7684 ${settings.cachedAccounts.length} \u4e2a\u8d26\u53f7\u3002`);
        }
        void refreshBackups();

        window.setTimeout(() => {
          if (!canceled) {
            void refreshAccountsInBackground(savedPinnedSourceId);
          }
        }, 150);
      } catch {
        if (!canceled) {
          pushLog("\u8bfb\u53d6\u672c\u5730\u7f13\u5b58\u5931\u8d25\uff0c\u5c06\u5c1d\u8bd5\u540e\u53f0\u626b\u63cf\u3002");
          window.setTimeout(() => {
            if (!canceled) {
              void refreshAccountsInBackground("");
            }
          }, 150);
        }
      }
    }

    void loadInitialState();

    return () => {
      canceled = true;
    };
  }, []);

  async function refreshAccountsInBackground(savedPinnedSourceId = pinnedSourceId) {
    setIsRefreshing(true);
    try {
        const detectedSteamPath = await invoke<string>("locate_steam_path");
        const nextAccounts = await invoke<SteamAccount[]>("scan_deadlock_accounts", { steamPath: detectedSteamPath });
      setSteamPath(detectedSteamPath);
      setAccounts(nextAccounts);
      setPinnedSourceId(savedPinnedSourceId);
      const nextSourceId = nextAccounts.some((account) => account.steamId === savedPinnedSourceId)
        ? savedPinnedSourceId
        : nextAccounts[0]?.steamId || "";
      setSourceId(nextSourceId);
      setTargetIds([]);
      await invoke("save_cached_accounts", { accounts: nextAccounts });
      pushLog(`\u5df2\u68c0\u6d4b\u5230 Steam userdata \u76ee\u5f55\uff1a${detectedSteamPath}`);
      pushLog(`${t.found} ${nextAccounts.length} \u4e2a Deadlock \u8d26\u53f7\u914d\u7f6e\u76ee\u5f55\u3002`);
      void refreshBackups();
    } catch {
      pushLog("\u672a\u81ea\u52a8\u68c0\u6d4b\u5230 Steam userdata \u76ee\u5f55\uff0c\u53ef\u4ee5\u624b\u52a8\u8f93\u5165\u3002");
    } finally {
      setIsRefreshing(false);
    }
  }

  function startWindowDrag(event: React.MouseEvent<HTMLElement>) {
    if (event.button !== 0) return;
    void appWindow.startDragging();
  }

  async function scanAccounts() {
    setIsBusy(true);
    pushLog("\u6b63\u5728\u626b\u63cf Steam userdata \u76ee\u5f55...");
    try {
      const detectedSteamPath = steamPath || (await invoke<string>("locate_steam_path"));
      const nextAccounts = await invoke<SteamAccount[]>("scan_deadlock_accounts", { steamPath: detectedSteamPath });
      setSteamPath(detectedSteamPath);
      setAccounts(nextAccounts);
      const nextSourceId = nextAccounts.some((account) => account.steamId === pinnedSourceId)
        ? pinnedSourceId
        : nextAccounts[0]?.steamId || "";
      setSourceId(nextSourceId);
      setTargetIds([]);
      await invoke("save_cached_accounts", { accounts: nextAccounts });
      pushLog(`${t.found} ${nextAccounts.length} \u4e2a Deadlock \u8d26\u53f7\u914d\u7f6e\u76ee\u5f55\u3002`);
    } catch (error) {
      pushLog(`${t.scanFailed}\uff1a${String(error)}`);
    } finally {
      setIsBusy(false);
    }
  }

  async function openSteamFolder() {
    try {
      const detectedSteamPath = steamPath || (await invoke<string>("locate_steam_path"));
      setSteamPath(detectedSteamPath);
      await invoke("open_folder", { path: detectedSteamPath });
      pushLog(`\u5df2\u6253\u5f00 userdata \u76ee\u5f55\uff1a${detectedSteamPath}`);
    } catch (error) {
      pushLog(`\u6253\u5f00\u6587\u4ef6\u5939\u5931\u8d25\uff1a${String(error)}`);
    }
  }

  async function syncSelected() {
    if (!sourceAccount || totalTargets === 0) {
      pushLog(`${t.chooseAccounts}\u3002`);
      return;
    }

    setIsBusy(true);
    try {
      const results = await invoke<SyncResult[]>("sync_deadlock_config", {
        sourceSteamId: sourceAccount.steamId,
        targetSteamIds: targetIds.filter((id) => id !== sourceAccount.steamId),
        steamPath
      });
      results.forEach((result) => {
        pushLog(`\u5df2\u540c\u6b65\u5230 ${result.targetSteamId}\u3002${t.backup}\uff1a${result.backupPath ?? t.none}`);
      });
      await refreshBackups();
      setDialog({
        kind: "success",
        title: "\u540c\u6b65\u6210\u529f",
        message: `\u5df2\u540c\u6b65\u5230 ${results.length} \u4e2a\u76ee\u6807\u8d26\u53f7\u3002`
      });
    } catch (error) {
      pushLog(`${t.syncFailed}\uff1a${String(error)}`);
      setDialog({
        kind: "error",
        title: "\u540c\u6b65\u5931\u8d25",
        message: String(error)
      });
    } finally {
      setIsBusy(false);
    }
  }

  function toggleTarget(steamId: string) {
    setTargetIds((current) => (current.includes(steamId) ? current.filter((id) => id !== steamId) : [...current, steamId]));
  }

  async function pinSourceAccount(steamId: string) {
    setPinnedSourceId(steamId);
    setSourceId(steamId);
    try {
      await invoke("save_pinned_source_id", { steamId });
      pushLog(`\u5df2\u8bbe\u7f6e\u4e3b\u8d26\u53f7\uff1a${steamId}`);
    } catch (error) {
      pushLog(`\u4fdd\u5b58\u4e3b\u8d26\u53f7\u5931\u8d25\uff1a${String(error)}`);
    }
  }

  async function clearBackupHistory() {
    try {
      await invoke("clear_backups");
      setBackups([]);
      setSelectedBackupNames([]);
      pushLog("\u5df2\u6e05\u7406\u6240\u6709\u5907\u4efd\u5386\u53f2\u3002");
      setDialog({
        kind: "success",
        title: "\u5df2\u6e05\u7406\u5907\u4efd",
        message: "\u6240\u6709\u5907\u4efd\u5386\u53f2\u5df2\u6e05\u7406\u3002"
      });
    } catch (error) {
      pushLog(`\u6e05\u7406\u5907\u4efd\u5931\u8d25\uff1a${String(error)}`);
      setDialog({
        kind: "error",
        title: "\u6e05\u7406\u5931\u8d25",
        message: String(error)
      });
    }
  }

  async function openBackupsFolder() {
    try {
      await invoke("open_backups_folder");
    } catch (error) {
      pushLog(`\u6253\u5f00\u5907\u4efd\u76ee\u5f55\u5931\u8d25\uff1a${String(error)}`);
    }
  }

  async function deleteSelectedBackups() {
    if (selectedBackupNames.length === 0) return;

    try {
      await invoke("delete_backups", { names: selectedBackupNames });
      pushLog(`\u5df2\u5220\u9664 ${selectedBackupNames.length} \u4e2a\u5907\u4efd\u3002`);
      setSelectedBackupNames([]);
      await refreshBackups();
      setDialog({
        kind: "success",
        title: "\u5df2\u5220\u9664\u5907\u4efd",
        message: "\u9009\u4e2d\u7684\u5907\u4efd\u5df2\u5220\u9664\u3002"
      });
    } catch (error) {
      pushLog(`\u5220\u9664\u5907\u4efd\u5931\u8d25\uff1a${String(error)}`);
      setDialog({
        kind: "error",
        title: "\u5220\u9664\u5931\u8d25",
        message: String(error)
      });
    }
  }

  async function saveBackupRetentionLimit() {
    const parsedLimit = Number(backupRetentionLimit);
    const normalizedLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 0;

    try {
      await invoke("save_backup_retention_limit", {
        limit: normalizedLimit > 0 ? normalizedLimit : null
      });
      setBackupRetentionLimit(String(normalizedLimit));
      await refreshBackups();
      pushLog(normalizedLimit > 0 ? `已设置最多保留 ${normalizedLimit} 个备份。` : "已关闭备份自动清理。");
      setDialog({
        kind: "success",
        title: "已保存设置",
        message: normalizedLimit > 0
          ? `超过 ${normalizedLimit} 个备份后会自动删除最旧的备份。`
          : "备份自动清理已关闭。"
      });
    } catch (error) {
      pushLog(`保存备份自动清理设置失败：${String(error)}`);
      setDialog({
        kind: "error",
        title: "保存失败",
        message: String(error)
      });
    }
  }

  return (
    <main className="app-shell">
      <div className="drag-strip" onMouseDown={startWindowDrag} />
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Gamepad2 size={22} />
          </div>
          <div>
            <strong>Deadlock</strong>
            <span>Config Sync</span>
          </div>
        </div>

        <nav className="nav">
          <NavItem id="accounts" activeNav={activeNav} setActiveNav={setActiveNav} icon={<Database size={18} />} label={t.accounts} badge={visibleAccounts.length} />
          <NavItem id="sync" activeNav={activeNav} setActiveNav={setActiveNav} icon={<Archive size={18} />} label={t.sync} />
          <NavItem id="backups" activeNav={activeNav} setActiveNav={setActiveNav} icon={<History size={18} />} label={t.backups} />
          <NavItem id="about" activeNav={activeNav} setActiveNav={setActiveNav} icon={<Info size={18} />} label={t.about} />
        </nav>

        <div className="profile-pill">
          <UserRound size={16} />
          <span>{sourceAccount?.steamId ?? t.noProfile}</span>
        </div>
        <small className="version">v{APP_VERSION}</small>
      </aside>

      <section className="workspace">
        <header className="app-header">
          <div className="title-block">
            <h1>{viewMeta.title}</h1>
            <span className="status-dot" />
            <p>{viewMeta.subtitle}</p>
          </div>

          <div className="header-actions">
            <label className="search-box">
              <Search size={16} />
              <input placeholder={t.search} />
            </label>
            <button className="ghost-button" onClick={openSteamFolder}>
              <Folder size={17} />
              {t.openFolder}
            </button>
            <div className="window-controls">
              <button aria-label="Minimize" onClick={() => void appWindow.minimize()} />
              <button aria-label="Maximize" onClick={() => void appWindow.toggleMaximize()} />
              <button aria-label="Close" onClick={() => void appWindow.close()} />
            </div>
          </div>
        </header>
        {isRefreshing ? (
          <div className="refresh-progress">
            <span />
          </div>
        ) : null}

        <section className="content-grid">
          {activeNav === "sync" && (
            <SyncView
              steamPath={steamPath}
              setSteamPath={setSteamPath}
              scanAccounts={scanAccounts}
              isBusy={isBusy}
              visibleAccounts={visibleAccounts}
              sourceAccount={sourceAccount}
              targetAccounts={targetAccounts}
              targetIds={targetIds}
              totalFiles={totalFiles}
              totalTargets={totalTargets}
              setSourceId={setSourceId}
              pinnedSourceId={pinnedSourceId}
              pinSourceAccount={pinSourceAccount}
              toggleTarget={toggleTarget}
              syncSelected={syncSelected}
            />
          )}

          {activeNav === "accounts" && (
            <section className="single-panel">
              <div className="column-head">
                <span>{t.accounts}</span>
                <button onClick={scanAccounts} disabled={isBusy}>
                  <RefreshCw size={16} />
                  {t.scan}
                </button>
              </div>
              <div className="stack">
                {visibleAccounts.map((account) => (
                  <AccountCard
                    key={account.steamId}
                    account={account}
                    tone="blue"
                    active={sourceAccount?.steamId === account.steamId}
                    actionLabel={t.setSource}
                    pinned={pinnedSourceId === account.steamId}
                    onPin={() => void pinSourceAccount(account.steamId)}
                    onClick={() => setSourceId(account.steamId)}
                  />
                ))}
              </div>
            </section>
          )}

          {activeNav === "backups" && (
            <BackupsView
              backups={backups}
              selectedBackupNames={selectedBackupNames}
              setSelectedBackupNames={setSelectedBackupNames}
              backupRetentionLimit={backupRetentionLimit}
              setBackupRetentionLimit={setBackupRetentionLimit}
              saveBackupRetentionLimit={saveBackupRetentionLimit}
              refreshBackups={refreshBackups}
              deleteSelectedBackups={deleteSelectedBackups}
              clearBackupHistory={clearBackupHistory}
              openBackupsFolder={openBackupsFolder}
            />
          )}

          {activeNav === "about" && (
            <AboutView />
          )}

          <section className="log-panel">
            <div>
              <ShieldCheck size={18} />
              <strong>{t.syncLog}</strong>
            </div>
            {logs.map((log) => (
              <p key={log}>{log}</p>
            ))}
          </section>
        </section>
      </section>
      {dialog ? <ResultDialog dialog={dialog} onClose={() => setDialog(null)} /> : null}
    </main>
  );
}

type ResultDialogProps = {
  dialog: { kind: "success" | "error"; title: string; message: string };
  onClose: () => void;
};

function ResultDialog({ dialog, onClose }: ResultDialogProps) {
  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div className={`result-dialog ${dialog.kind}`} role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-icon">{dialog.kind === "success" ? <Check size={24} /> : "!"}</div>
        <strong>{dialog.title}</strong>
        <p>{dialog.message}</p>
        <button onClick={onClose} autoFocus>
          知道了
        </button>
      </div>
    </div>
  );
}

type NavItemProps = {
  id: NavId;
  activeNav: NavId;
  setActiveNav: (id: NavId) => void;
  icon: ReactNode;
  label: string;
  badge?: number;
};

function NavItem({ id, activeNav, setActiveNav, icon, label, badge }: NavItemProps) {
  return (
    <button className={`nav-item ${activeNav === id ? "is-active" : ""}`} onClick={() => setActiveNav(id)}>
      {icon}
      {label}
      {badge !== undefined ? <span>{badge}</span> : null}
    </button>
  );
}

type SteamPathPanelProps = {
  steamPath: string;
  setSteamPath: (value: string) => void;
  scanAccounts: () => void;
  isBusy: boolean;
};

function SteamPathPanel({ steamPath, setSteamPath, scanAccounts, isBusy }: SteamPathPanelProps) {
  return (
    <section className="cloud-panel">
      <div className="panel-title">
        <Cloud size={26} />
        <div>
          <strong>{t.appidFolder}</strong>
          <p>{t.fixedScope}</p>
        </div>
      </div>
      <div className="path-row">
        <input value={steamPath} onChange={(event) => setSteamPath(event.target.value)} placeholder={t.pathPlaceholder} />
        <button onClick={scanAccounts} disabled={isBusy}>
          <RefreshCw size={17} />
          {t.scan}
        </button>
      </div>
      <p className="helper-note">如果没有找到你的 Steam 账号，请先启动一次 Deadlock 来创建 config 文件夹。</p>
    </section>
  );
}

type SyncViewProps = {
  steamPath: string;
  setSteamPath: (value: string) => void;
  scanAccounts: () => void;
  isBusy: boolean;
  visibleAccounts: SteamAccount[];
  sourceAccount: SteamAccount;
  targetAccounts: SteamAccount[];
  targetIds: string[];
  totalFiles: number;
  totalTargets: number;
  setSourceId: (id: string) => void;
  pinnedSourceId: string;
  pinSourceAccount: (id: string) => void;
  toggleTarget: (id: string) => void;
  syncSelected: () => void;
};

function SyncView({
  steamPath,
  setSteamPath,
  scanAccounts,
  isBusy,
  visibleAccounts,
  sourceAccount,
  targetAccounts,
  targetIds,
  totalFiles,
  totalTargets,
  setSourceId,
  pinnedSourceId,
  pinSourceAccount,
  toggleTarget,
  syncSelected
}: SyncViewProps) {
  return (
    <>
      <SteamPathPanel steamPath={steamPath} setSteamPath={setSteamPath} scanAccounts={scanAccounts} isBusy={isBusy} />

      <section className="sync-strip">
        <label>
          <input type="checkbox" checked readOnly />
          {t.backupBeforeSync}
        </label>
        <span>
          {t.found} {visibleAccounts.length} {t.accountsUnit} · {totalFiles} {t.filesUnit}
        </span>
        <button onClick={syncSelected} disabled={isBusy || totalTargets === 0}>
          <FolderSync size={17} />
          {t.syncNow}
        </button>
      </section>

      <section className="columns">
        <div>
          <div className="column-head">
            <span>{t.source}</span>
          </div>
          <div className="stack">
            {visibleAccounts.map((account) => (
              <AccountCard
                key={account.steamId}
                account={account}
                tone="blue"
                active={sourceAccount?.steamId === account.steamId}
                actionLabel={t.setSource}
                pinned={pinnedSourceId === account.steamId}
                onPin={() => void pinSourceAccount(account.steamId)}
                onClick={() => setSourceId(account.steamId)}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="column-head">
            <span>{t.targets}</span>
          </div>
          <div className="stack">
            {targetAccounts.map((account) => (
              <AccountCard
                key={account.steamId}
                account={account}
                tone="amber"
                active={targetIds.includes(account.steamId)}
                actionLabel={t.selectTarget}
                onClick={() => toggleTarget(account.steamId)}
              />
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

type BackupsViewProps = {
  backups: BackupEntry[];
  selectedBackupNames: string[];
  setSelectedBackupNames: (names: string[]) => void;
  backupRetentionLimit: string;
  setBackupRetentionLimit: (value: string) => void;
  saveBackupRetentionLimit: () => void;
  refreshBackups: () => void;
  deleteSelectedBackups: () => void;
  clearBackupHistory: () => void;
  openBackupsFolder: () => void;
};

function BackupsView({
  backups,
  selectedBackupNames,
  setSelectedBackupNames,
  backupRetentionLimit,
  setBackupRetentionLimit,
  saveBackupRetentionLimit,
  refreshBackups,
  deleteSelectedBackups,
  clearBackupHistory,
  openBackupsFolder
}: BackupsViewProps) {
  const allSelected = backups.length > 0 && selectedBackupNames.length === backups.length;

  function toggleBackup(name: string) {
    setSelectedBackupNames(
      selectedBackupNames.includes(name)
        ? selectedBackupNames.filter((selectedName) => selectedName !== name)
        : [...selectedBackupNames, name]
    );
  }

  function toggleAllBackups() {
    setSelectedBackupNames(allSelected ? [] : backups.map((backup) => backup.name));
  }

  return (
    <section className="single-panel">
      <div className="column-head">
        <span>备份历史</span>
        <div className="backup-actions">
          <button onClick={toggleAllBackups} disabled={backups.length === 0}>
            {allSelected ? "取消全选" : "全选"}
          </button>
          <button onClick={refreshBackups}>
            <RefreshCw size={16} />
            刷新
          </button>
          <button onClick={openBackupsFolder}>
            <Folder size={16} />
            打开文件夹
          </button>
          <button className="danger-button" onClick={deleteSelectedBackups} disabled={selectedBackupNames.length === 0}>
            <Trash2 size={16} />
            删除选中
          </button>
          <button className="danger-button" onClick={clearBackupHistory} disabled={backups.length === 0}>
            <Trash2 size={16} />
            清理全部
          </button>
        </div>
      </div>

      <div className="backup-retention">
        <div>
          <strong>自动清理备份</strong>
          <p>超过保留数量后自动删除最旧的备份，填 0 表示关闭。</p>
        </div>
        <label>
          <span>最多保留</span>
          <input
            type="number"
            min="0"
            step="1"
            value={backupRetentionLimit}
            onChange={(event) => setBackupRetentionLimit(event.target.value.replace(/[^\d]/g, ""))}
          />
          <span>个</span>
        </label>
        <button onClick={saveBackupRetentionLimit}>保存设置</button>
      </div>

      {backups.length === 0 ? (
        <p>暂无备份。同步前会自动备份目标账号原目录。</p>
      ) : (
        <div className="backup-list">
          {backups.map((backup) => (
            <div className={`backup-card ${selectedBackupNames.includes(backup.name) ? "is-selected" : ""}`} key={backup.path}>
              <label className="backup-check">
                <input
                  type="checkbox"
                  checked={selectedBackupNames.includes(backup.name)}
                  onChange={() => toggleBackup(backup.name)}
                />
              </label>
              <div>
                <strong>{backup.targetSteamId || backup.name}</strong>
                <p>{formatBackupTime(backup.createdAt)}</p>
                <span>
                  {backup.fileCount} 个文件 · {formatSize(backup.folderSize)}
                </span>
              </div>
              <code title={backup.path}>{backup.path}</code>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function formatBackupTime(value: string | null) {
  if (!value) return "未知时间";
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return value;
  return new Date(seconds * 1000).toLocaleString("zh-CN", { hour12: false });
}

function AboutView() {
  const githubUrl = "https://github.com/anyongye/DeadlockConfigSync";

  return (
    <section className="single-panel about-panel">
      <strong>Deadlock Config Sync</strong>
      <p>版本 {APP_VERSION}</p>
      <p>用于在不同 Steam 账号之间同步 Deadlock 配置目录。</p>
      <button onClick={() => void invoke("open_url", { url: githubUrl })}>{githubUrl}</button>
    </section>
  );
}

type AccountCardProps = {
  account: SteamAccount;
  tone: "blue" | "amber";
  active: boolean;
  actionLabel: string;
  pinned?: boolean;
  onPin?: () => void;
  onClick: () => void;
};

function AccountCard({ account, tone, active, actionLabel, pinned = false, onPin, onClick }: AccountCardProps) {
  return (
    <div className={`account-card ${tone} ${active ? "is-active" : ""}`} role="button" tabIndex={0} onClick={onClick}>
      <div className="card-main">
        <div>
          <strong>{account.personaName ?? "\u672a\u8bfb\u53d6\u5230 Steam \u6635\u79f0"}</strong>
          <em>{account.steamId}</em>
          <span>
            {t.file} {account.fileCount} · {formatSize(account.folderSize)} · {formatAccountTime(account.modifiedAt)}
          </span>
        </div>
        <div className="checkmark">{active ? <Check size={16} /> : null}</div>
      </div>
      <div className="card-foot">
        <span title={account.path}>{account.path}</span>
        <span>
          <Folder size={17} />
          <HardDrive size={17} />
          {actionLabel}
        </span>
      </div>
      {onPin ? (
        <div className="pin-row">
          <button
            type="button"
            className={`pin-button ${pinned ? "is-pinned" : ""}`}
            onClick={(event) => {
              event.stopPropagation();
              onPin();
            }}
          >
            {pinned ? "\u5df2\u8bbe\u4e3a\u4e3b\u8d26\u53f7" : "\u8bbe\u4e3a\u4e3b\u8d26\u53f7"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function formatAccountTime(value: string | null) {
  if (!value) return t.noModifiedTime;
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return value;
  return new Date(seconds * 1000).toLocaleString("zh-CN", { hour12: false });
}

export default App;
