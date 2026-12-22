"""End-to-end backup tests. All files and WAL writers are synthetic and local."""
import hashlib
import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path


BACKUP = Path(__file__).resolve().parents[1] / 'deploy' / 'friends' / 'backup.py'
DBS = ('accounts.sqlite', 'spy-words.sqlite')
PENDING = 'accounts.sqlite.pending'
ALICE, BOB = '12345678', '87654321'


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def query(path, sql):
    # Read a standalone database. A stray WAL cannot make a bad copy look good.
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro&immutable=1', uri=True)) as db:
        return db.execute(sql).fetchall()


class BackupTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='pgj-backup-')
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.root = self.base / '测试 data'
        self.root.mkdir()
        self.manual = self.root / 'backups'
        self.daily = self.manual / 'daily'
        self.status = self.root / 'backup-status.json'

        # Keep the databases open during backup. The table schemas are in the
        # main files, and committed profile, score and word rows only in WAL.
        self.accounts = self.writer(DBS[0], """
            CREATE TABLE users(uid TEXT PRIMARY KEY, name TEXT, avatar INTEGER, created_at INTEGER, recovery_hash TEXT);
            CREATE TABLE devices(token_hash TEXT PRIMARY KEY, uid TEXT REFERENCES users(uid));
            CREATE TABLE results(uid TEXT REFERENCES users(uid), match_id TEXT, game_id TEXT, mode TEXT,
                                 change INTEGER, at INTEGER, PRIMARY KEY(uid,match_id));
            PRAGMA user_version=1;
        """)
        self.accounts.executemany('INSERT INTO users VALUES (?,?,0,1000,NULL)', [(ALICE,'甲'),(BOB,'乙')])
        self.accounts.executemany('INSERT INTO results VALUES (?,?,?,?,?,?)', [
            (uid, 'a'*32, 'poker', 'friends', change, 1700000000000) for uid,change in [(ALICE,-10),(BOB,10)]
        ])
        self.accounts.commit()
        self.words = self.writer(DBS[1], """
            CREATE TABLE spy_packs(id TEXT PRIMARY KEY, owner TEXT, name TEXT, revision TEXT);
            CREATE TABLE spy_words(pack_id TEXT REFERENCES spy_packs(id), pair_key TEXT, a TEXT, b TEXT,
                                   theme TEXT, level INTEGER, PRIMARY KEY(pack_id,pair_key));
        """)
        self.words.execute("INSERT INTO spy_packs VALUES ('','', '内置词库','1')")
        self.words.execute("INSERT INTO spy_words VALUES ('','pair','云','雾','天气',0)")
        self.words.commit()

        job = dict(id='b'*32, gameId='uno', mode='friends', at=1700000001000,
                   rows=[dict(uid=ALICE,change=1),dict(uid=BOB,change=0)])
        filename = hashlib.sha256(job['id'].encode()).hexdigest()+'.json'
        self.retry = Path(PENDING) / filename
        (self.root / PENDING).mkdir()
        (self.root / self.retry).write_text(json.dumps(job), encoding='utf-8')
        (self.root / PENDING / (filename+'.tmp')).write_bytes(b'unfinished')
        for name in ('rooms.sqlite','rooms.sqlite.pending','rooms.sqlite.pending.tmp'):
            (self.root / name).write_bytes(b'private table state')

    def writer(self, name, schema):
        db = sqlite3.connect(self.root / name)
        self.addCleanup(db.close)
        self.assertEqual(db.execute('PRAGMA journal_mode=WAL').fetchone()[0], 'wal')
        db.execute('PRAGMA wal_autocheckpoint=0')
        db.executescript(schema)
        db.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        return db

    def cli(self, *args, ok=True):
        result = subprocess.run([sys.executable, '-B', str(BACKUP), *map(str,args)], cwd=self.base,
                                capture_output=True, timeout=25, encoding='utf-8', errors='replace')
        self.assertEqual(result.returncode == 0, ok, result.stdout + result.stderr)

    def take(self):
        before = set(self.manual.iterdir()) if self.manual.exists() else set()
        self.cli(self.root)
        [saved] = [p for p in self.manual.iterdir() if p not in before and p.is_dir() and p.name != 'daily']
        return saved

    def assert_data(self, folder):
        self.assertEqual(query(folder / DBS[0], 'SELECT name FROM users ORDER BY uid'), [('甲',),('乙',)])
        self.assertEqual(query(folder / DBS[0], 'SELECT change FROM results ORDER BY uid'), [(-10,),(10,)])
        self.assertEqual(query(folder / DBS[1], 'SELECT a,b FROM spy_words'), [('云','雾')])
        self.assertEqual(read(folder / self.retry), read(self.root / self.retry))
        self.assertEqual(list((folder / PENDING).iterdir()), [folder / self.retry])
        self.assertFalse(any(p.name.startswith('rooms.sqlite') for p in folder.rglob('*')))

    def test_wal_backup_verify_and_restore(self):
        self.assertEqual(query(self.root / DBS[0], 'SELECT count(*) FROM results'), [(0,)])
        saved = self.take()
        manifest = read(saved / 'manifest.json')
        expected = {Path(name).as_posix(): hashlib.sha256((saved / name).read_bytes()).hexdigest()
                    for name in (*DBS,self.retry)}
        self.assertEqual(manifest['files'], expected)
        self.cli('--verify',saved)
        self.assert_data(saved)
        target = self.base / '恢复结果'
        self.cli('--restore',saved,target)
        self.assert_data(target)

    def test_restore_never_overwrites_even_an_empty_directory(self):
        saved = self.take()
        target = self.base / 'existing'
        target.mkdir()
        self.cli('--restore',saved,target,ok=False)
        self.assertEqual(list(target.iterdir()), [])
        marker = target / DBS[0]
        marker.write_bytes(b'keep me')
        self.cli('--restore',saved,target,ok=False)
        self.assertEqual(marker.read_bytes(), b'keep me')
        self.assertEqual(list(target.iterdir()), [marker])

    def test_label_migration_and_history_survive_restore(self):
        self.accounts.executescript("""
            PRAGMA user_version=2;
            CREATE TABLE account_labels(uid TEXT PRIMARY KEY, label TEXT, version INTEGER, updated_at INTEGER);
            CREATE TABLE account_label_history(uid TEXT, version INTEGER, previous TEXT, label TEXT, source TEXT, changed_at INTEGER);
            CREATE TABLE account_label_batches(batch TEXT PRIMARY KEY, fingerprint TEXT, total INTEGER, applied_at INTEGER);
        """)
        self.accounts.execute("INSERT INTO account_labels VALUES (?,'suspect',1,2000)", (ALICE,))
        self.accounts.execute("INSERT INTO account_label_history VALUES (?,1,'normal','suspect','admin',2000)", (ALICE,))
        self.accounts.commit()
        saved = self.take()
        target = self.base / 'restored-with-labels'
        self.cli('--restore',saved,target)
        self.assert_data(target)
        self.assertEqual(query(target / DBS[0], 'SELECT * FROM account_labels'), [(ALICE, 'suspect', 1, 2000)])
        self.assertEqual(query(target / DBS[0], 'SELECT previous FROM account_label_history'), [('normal',)])
        self.accounts.execute('DROP TABLE account_labels')
        self.accounts.commit()
        self.cli(self.root,'--automatic',ok=False)

    def test_wardrobe_and_pending_awards_survive_restore(self):
        self.accounts.executescript("""
            PRAGMA user_version=3;
            CREATE TABLE account_labels(uid TEXT PRIMARY KEY);
            CREATE TABLE account_label_history(uid TEXT);
            CREATE TABLE account_label_batches(batch TEXT PRIMARY KEY);
            CREATE TABLE account_looks(uid TEXT PRIMARY KEY, frame TEXT);
            CREATE TABLE account_gatherings(match_id TEXT PRIMARY KEY, gathering TEXT);
            CREATE TABLE account_achievements(uid TEXT, badge TEXT);
        """)
        self.accounts.execute("INSERT INTO account_looks VALUES (?,'leaf')", (ALICE,))
        self.accounts.execute("INSERT INTO account_achievements VALUES (?,'actor')", (BOB,))
        self.accounts.execute("INSERT INTO account_gatherings VALUES (?,?)", ('a'*32,'f'*20))
        self.accounts.commit()
        job = read(self.root / self.retry)
        job['gameId'] = 'sync'
        job['gathering'] = 'a' * 20
        job['rows'][0]['feats'] = ['prophet']
        (self.root / self.retry).write_text(json.dumps(job), encoding='utf-8')
        saved = self.take()
        target = self.base / 'restored-growth'
        self.cli('--restore',saved,target)
        self.assert_data(target)
        self.assertEqual(query(target / DBS[0], 'SELECT * FROM account_looks'), [(ALICE, 'leaf')])
        self.assertEqual(query(target / DBS[0], 'SELECT * FROM account_achievements'), [(BOB, 'actor')])
        self.assertEqual(query(target / DBS[0], 'SELECT * FROM account_gatherings'), [('a'*32,'f'*20)])
        for game in ['dice', 'sketch', 'tianji']:
            job['gameId'] = game
            job['rows'][0]['feats'] = []
            (self.root / self.retry).write_text(json.dumps(job), encoding='utf-8')
            self.cli('--verify', self.take())
        job['rows'][0]['feats'] = ['untrusted']
        (self.root / self.retry).write_text(json.dumps(job), encoding='utf-8')
        self.cli(self.root,'--automatic',ok=False)
        job['rows'][0]['feats'] = []
        (self.root / self.retry).write_text(json.dumps(job), encoding='utf-8')
        self.accounts.execute('DROP TABLE account_looks')
        self.accounts.commit()
        self.cli(self.root,'--automatic',ok=False)

    def test_corrupt_database_and_changed_retry_are_rejected(self):
        saved = self.take()
        for name in (DBS[0],DBS[1],self.retry):
            with self.subTest(name=str(name)):
                path = saved / name
                original = path.read_bytes()
                # Whitespace keeps the job valid JSON but changes the checksum.
                path.write_bytes(original + b' ' if name == self.retry else b'corrupt database')
                self.cli('--verify',saved,ok=False)
                target = self.base / 'bad-restore'
                self.cli('--restore',saved,target,ok=False)
                self.assertFalse(target.exists())
                path.write_bytes(original)
        self.cli('--verify',saved)

    def test_empty_pending_queue_is_optional(self):
        (self.root / self.retry).unlink()
        saved = self.take()
        self.assertEqual(set(read(saved / 'manifest.json')['files']), set(DBS))
        target = self.base / 'no-queue'
        self.cli('--restore',saved,target)
        self.assertFalse((target / PENDING).exists())
        self.assertEqual(query(target / DBS[0], 'SELECT count(*) FROM results'), [(2,)])

    def test_valid_sqlite_with_unrelated_tables_is_rejected(self):
        for db,table in [(self.accounts, 'results'),(self.words, 'spy_words')]:
            with self.subTest(table=table):
                db.execute('ALTER TABLE '+table+' RENAME TO unrelated')
                db.commit()
                self.assertEqual(db.execute('PRAGMA quick_check').fetchall(), [('ok',)])
                self.cli(self.root,ok=False)
                db.execute('ALTER TABLE unrelated RENAME TO '+table)
                db.commit()
        self.assertFalse(any(self.manual.glob('*/manifest.json')))

    def test_unreplayable_results_are_rejected_before_publishing(self):
        path = self.root / self.retry
        original = read(path)
        bad_jobs = (
            dict(gameId='unknown'), dict(mode='casual'), dict(at='1700000001000'),
            dict(at=True), dict(at=2**53), dict(rows=[]), dict(rows=original['rows']*7),
            dict(rows=[dict(uid='00000000',change=1)]),
            dict(rows=[dict(uid='1234567x',change=1)]),
            dict(rows=[dict(uid=ALICE,change=1.25)]),
            dict(rows=[dict(uid=ALICE,change=False)]),
            dict(rows=[dict(uid=ALICE,change=2**53)]),
        )
        for bad in bad_jobs:
            with self.subTest(job=bad):
                path.write_text(json.dumps({**original, **bad}), encoding='utf-8')
                self.cli(self.root,ok=False)
        self.assertFalse(any(self.manual.glob('*/manifest.json')))

    def test_daily_rotation_preserves_manual_snapshot(self):
        manual = self.take()
        for i in range(9):
            self.accounts.execute('UPDATE users SET avatar=? WHERE uid=?', (i%8,ALICE))
            self.accounts.execute('UPDATE users SET name=? WHERE uid=?', ('player-'+str(i),ALICE))
            self.accounts.commit()
            self.cli(self.root,'--automatic')
        daily = sorted(p for p in self.daily.iterdir() if p.is_dir())
        self.assertEqual(len(daily), 7)
        self.assertEqual([query(p / DBS[0],'SELECT name FROM users ORDER BY uid')[0][0] for p in daily],
                         ['player-'+str(i) for i in range(2,9)])
        self.assertGreater(read(self.status)['backupAt'], 10**12)
        self.cli('--verify',daily[-1])
        self.cli('--verify',manual)
        self.assert_data(manual)

    def test_failed_daily_snapshot_records_failure_and_keeps_last_good_copy(self):
        self.cli(self.root,'--automatic')
        [good] = self.daily.iterdir()
        before = read(self.status)['backupAt']
        self.words.close()
        (self.root / DBS[1]).write_bytes(b'invalid sqlite')
        self.cli(self.root,'--automatic',ok=False)
        status = read(self.status)
        self.assertEqual(status['backupAt'],before)
        self.assertGreaterEqual(status['backupFailedAt'],before)
        self.assertEqual(list(self.daily.iterdir()), [good])
        self.cli('--verify',good)
        self.assert_data(good)


if __name__ == '__main__':
    unittest.main(verbosity=2)
