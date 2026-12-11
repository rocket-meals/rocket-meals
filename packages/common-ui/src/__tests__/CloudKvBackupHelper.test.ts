import { commonTranslations, createTranslator, TranslationLanguage } from 'repo-depkit-common';
import { buildCloudKvBackupTexts, fingerprintKvEntries, getCloudKvBackupModifiedAt, getCloudKvBackupPath, readCloudKvBackup, resetCloudKvBackupState, writeCloudKvBackup, type CloudKvBackupStorage } from '../helpers/CloudKvBackupHelper';
import { KV_BACKUP_FILE_TYPE } from '../helpers/KvBackupHelper';

class MemoryCloudStorage implements CloudKvBackupStorage {
  readonly files = new Map<string, { data: string; modifiedAt: Date }>();
  readonly writes: string[] = [];
  constructor(private readonly available = true) {}
  async isAvailable(): Promise<boolean> {
    return this.available;
  }
  async exists(path: string): Promise<boolean> {
    return this.files.has(path);
  }
  async readFile(path: string): Promise<string> {
    const file = this.files.get(path);
    if (!file) throw new Error('missing');
    return file.data;
  }
  async writeFile(path: string, data: string): Promise<void> {
    this.writes.push(path);
    this.files.set(path, { data, modifiedAt: new Date('2026-12-11T10:00:00.000Z') });
  }
  async getModifiedAt(path: string): Promise<Date | null> {
    return this.files.get(path)?.modifiedAt ?? null;
  }
}

const entriesLoader = (entries: Record<string, string>) => async () => entries;

describe('CloudKvBackupHelper', () => {
  beforeEach(() => resetCloudKvBackupState());

  it('builds one backup file per app', () => {
    expect(getCloudKvBackupPath('geonexia')).toBe('/geonexia-auto-backup.json');
  });

  it('fingerprints independent of key order and sensitive to values', () => {
    expect(fingerprintKvEntries({ a: '1', b: '2' })).toBe(fingerprintKvEntries({ b: '2', a: '1' }));
    expect(fingerprintKvEntries({ a: '1' })).not.toBe(fingerprintKvEntries({ a: '2' }));
  });

  it('writes a backup that reads back as a valid kv backup', async () => {
    const storage = new MemoryCloudStorage();
    const result = await writeCloudKvBackup(storage, { app: 'geonexia', loadEntries: entriesLoader({ a: '1' }) });
    expect(result).toBe('written');
    const backup = await readCloudKvBackup(storage, 'geonexia');
    expect(backup?.type).toBe(KV_BACKUP_FILE_TYPE);
    expect(backup?.app).toBe('geonexia');
    expect(backup?.entries).toEqual({ a: '1' });
  });

  it('skips unchanged content unless forced', async () => {
    const storage = new MemoryCloudStorage();
    const options = { app: 'geonexia', loadEntries: entriesLoader({ a: '1' }) };
    await writeCloudKvBackup(storage, options);
    expect(await writeCloudKvBackup(storage, options)).toBe('unchanged');
    expect(await writeCloudKvBackup(storage, { ...options, force: true })).toBe('written');
    expect(storage.writes).toHaveLength(2);
  });

  it('shares one write between overlapping calls', async () => {
    const storage = new MemoryCloudStorage();
    const options = { app: 'geonexia', loadEntries: entriesLoader({ a: '1' }) };
    await Promise.all([writeCloudKvBackup(storage, options), writeCloudKvBackup(storage, options)]);
    expect(storage.writes).toHaveLength(1);
  });

  it('does nothing without cloud', async () => {
    const storage = new MemoryCloudStorage(false);
    expect(await writeCloudKvBackup(storage, { app: 'geonexia', loadEntries: entriesLoader({ a: '1' }) })).toBe('unavailable');
    expect(await readCloudKvBackup(storage, 'geonexia')).toBeNull();
    expect(await getCloudKvBackupModifiedAt(storage, 'geonexia')).toBeNull();
  });

  it('returns null when no backup exists yet', async () => {
    const storage = new MemoryCloudStorage();
    expect(await readCloudKvBackup(storage, 'geonexia')).toBeNull();
    expect(await getCloudKvBackupModifiedAt(storage, 'geonexia')).toBeNull();
  });
});

describe('buildCloudKvBackupTexts', () => {
  it('resolves every text from the shared catalogue', () => {
    const translate = createTranslator({ resources: commonTranslations, language: TranslationLanguage.DE });
    const texts = buildCloudKvBackupTexts(translate);
    for (const [name, text] of Object.entries(texts)) {
      expect({ name, text }).toEqual({ name, text: expect.not.stringMatching(/^cloud_backup_|^restart_/) });
    }
    expect(texts.valueLastBackup).toContain('{{date}}');
  });
});
